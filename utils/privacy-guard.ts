import type { PrivacyApiClient } from '../api/privacy-client';
import { PRIVACY_API } from '../api/privacy-transport';
import {
  clearStoredConsent,
  readStoredConsent,
  writeStoredConsent,
  type KeyValueStore,
} from './consent-store';
import { PrivacyDialogBus, privacyDialogBus } from './privacy-dialog-bus';
import { recordConsentPost, recordGuardedCall, recordMetadataRead } from './privacy-usage';
import { decideStartup } from './privacy-startup';
import type {
  ConsentScene,
  DialogDecision,
  DialogRequest,
  GuardedApiName,
  PolicySummary,
  PrivacySetting,
  StartupDecision,
} from './privacy-types';

export interface GuardLogger {
  info(message: string): void;
  warn(message: string): void;
}

const silentLogger: GuardLogger = {
  info: () => undefined,
  warn: () => undefined,
};

/** 供测试注入的 wx 表面，避免单元测试依赖真实小程序运行时。 */
export interface WxPrivacySurface {
  getPrivacySetting(opts: { success: (res: PrivacySetting) => void; fail?: (err: unknown) => void }): void;
  onNeedPrivacyAuthorization(cb: (resolve: (arg: { event: string; buttonId: string }) => void, event: unknown) => void): void;
  offNeedPrivacyAuthorization?(cb: unknown): void;
  showToast(opts: { title: string; icon?: string; duration?: number }): void;
  openPrivacyContract(opts?: { success?: (res: unknown) => void; fail?: (err: unknown) => void }): void;
}

export class PrivacyConsentRejectedError extends Error {
  readonly apiName: string;
  constructor(apiName: string) {
    super('用户未同意隐私授权，' + apiName + ' 调用已取消');
    this.name = 'PrivacyConsentRejectedError';
    this.apiName = apiName;
  }
}

export interface PrivacyGuardOptions {
  api: PrivacyApiClient;
  store: KeyValueStore;
  logger?: GuardLogger;
  dialogBus?: PrivacyDialogBus;
}

const API_LABELS: Record<GuardedApiName, string> = {
  getPhoneNumber: '获取手机号',
  chooseMedia: '选择图片或视频',
  scanCode: '扫码',
  getLocation: '获取位置信息',
};

export class PrivacyGuard {
  private readonly api: PrivacyApiClient;
  private readonly store: KeyValueStore;
  private readonly logger: GuardLogger;
  private readonly bus: PrivacyDialogBus;
  private consentVersion: string | null = null;
  private policyVersion = '';
  private policySummary = '';
  /** 指引版本变更标记：boot 时由 consent-status 写入，决定重新授权时使用的场景。 */
  private needReconsent = false;
  private changeSummary: string[] = [];
  private pendingNativeResolve: ((arg: { event: string; buttonId: string }) => void) | null = null;
  private dialogPromise: Promise<DialogDecision> | null = null;
  private dialogResolve: ((decision: DialogDecision) => void) | null = null;
  private nativeHandler: ((resolve: (arg: { event: string; buttonId: string }) => void, event: unknown) => void) | null = null;
  private installed = false;

  constructor(options: PrivacyGuardOptions) {
    this.api = options.api;
    this.store = options.store;
    this.logger = options.logger || silentLogger;
    this.bus = options.dialogBus || privacyDialogBus;
  }

  /** 注册 wx.onNeedPrivacyAuthorization：平台因隐私接口调用触发授权要求时接管。 */
  install(wxApi: WxPrivacySurface): void {
    if (this.installed) return;
    this.installed = true;
    this.nativeHandler = (resolve, event) => {
      this.pendingNativeResolve = resolve;
      this.logger.info('wx.onNeedPrivacyAuthorization 触发：' + JSON.stringify(event));
      if (this.hasValidConsent()) {
        this.resolveNativeAuthorization();
        return;
      }
      if (!this.dialogPromise) {
        void this.presentDialog({
          apiName: 'onNeedPrivacyAuthorization',
          scene: 'on_demand',
          title: '需要隐私授权',
          summary: this.policySummary || '该功能会使用你的隐私信息，请确认后继续。',
          changeSummary: this.changeSummary.slice(),
          policyVersion: this.policyVersion,
        });
      }
    };
    wxApi.onNeedPrivacyAuthorization(this.nativeHandler);
  }

  uninstall(wxApi: WxPrivacySurface): void {
    if (this.nativeHandler && wxApi.offNeedPrivacyAuthorization) {
      wxApi.offNeedPrivacyAuthorization(this.nativeHandler);
    }
    this.nativeHandler = null;
    this.installed = false;
  }

  /** 启动拦截：首页渲染前决定是否先进入授权页。 */
  async boot(wxApi: WxPrivacySurface): Promise<StartupDecision> {
    const setting = await this.readPrivacySetting(wxApi);
    const stored = readStoredConsent(this.store);
    const firstLaunch = !stored && !this.store.get('clawhunt_privacy_launched');
    this.store.set('clawhunt_privacy_launched', '1');
    const status = await this.api.getConsentStatus();
    recordMetadataRead();
    this.policyVersion = status.currentPolicyVersion;
    const needReconsent = status.need_reconsent ||
      (!!stored && !!stored.consentVersion && status.currentPolicyVersion !== stored.consentVersion);
    this.needReconsent = needReconsent;
    const decision = decideStartup({
      firstLaunch,
      needAuthorization: setting.needAuthorization,
      needReconsent,
    });
    if (decision.action === 'home') {
      this.consentVersion = stored ? stored.consentVersion : null;
    }
    this.logger.info('启动拦截决策：' + JSON.stringify(decision));
    return decision;
  }

  /** 拉取当前指引摘要，用于授权页与弹窗展示。 */
  async loadPolicy(): Promise<PolicySummary> {
    const policy = await this.api.getPolicyCurrent();
    recordMetadataRead();
    this.policyVersion = policy.version;
    this.policySummary = policy.summary;
    this.changeSummary = policy.changeSummary.slice();
    return policy;
  }

  hasValidConsent(): boolean {
    const stored = readStoredConsent(this.store);
    if (!stored || stored.consented !== true) return false;
    // 指引版本已更新且尚未重新同意时，旧同意不再视为有效。
    if (this.needReconsent && this.policyVersion && stored.consentVersion !== this.policyVersion) {
      return false;
    }
    return true;
  }

  getConsentVersion(): string | null {
    return this.consentVersion;
  }

  /**
   * 是否仍需要展示授权页：从未同意，或指引版本更新后尚未重新同意。
   * 首页据此决定是否先跳授权页。
   */
  requiresConsentPage(): boolean {
    return !this.hasValidConsent() || this.needReconsent;
  }

  /** 授权页/弹窗点击「同意并继续」后调用：上报一次并落库。 */
  async submitAgreement(scene: ConsentScene): Promise<{ ok: boolean; consentId: string }> {
    const receipt = await this.api.submitConsent({ action: 'agree', scene });
    recordConsentPost();
    if (receipt.ok) {
      this.consentVersion = receipt.policyVersion || this.policyVersion;
      // 同意成功后重新授权标记失效：否则首页沿用启动时的旧结论会再次跳回授权页。
      this.needReconsent = false;
      writeStoredConsent(this.store, {
        consented: true,
        consentVersion: this.consentVersion,
        scene,
        agreedAt: receipt.agreedAt || new Date().toISOString(),
      });
    }
    return { ok: receipt.ok, consentId: receipt.consentId };
  }

  /** 撤回授权（隐私设置页用）。 */
  revoke(): void {
    clearStoredConsent(this.store);
    this.consentVersion = null;
  }

  /**
   * 受控隐私接口：弹窗同意后才执行原始调用，拒绝则 reject 并 toast。
   * AC5 依赖此入口。
   */
  async runGuarded<T>(apiName: GuardedApiName, invoke: () => Promise<T>): Promise<T> {
    const allowed = await this.ensureConsent(apiName, 'on_demand');
    if (!allowed) {
      throw new PrivacyConsentRejectedError(apiName);
    }
    recordGuardedCall(apiName);
    return invoke();
  }

  /** 页面进入前判断：受限模式下需要重新授权的入口用它来决定是否弹窗。 */
  async ensureConsent(apiName: string, scene: ConsentScene): Promise<boolean> {
    if (this.hasValidConsent()) return true;
    const effective = this.effectiveScene(scene);
    const decision = await this.presentDialog({
      apiName,
      scene: effective,
      title: effective === 'version_update' ? '隐私指引已更新' : '需要隐私授权',
      summary:
        effective === 'version_update'
          ? '隐私指引已更新，请确认变更摘要后继续使用需登录的功能。'
          : '「' + (API_LABELS[apiName as GuardedApiName] || apiName) + '」需要你的授权后才能继续。',
      changeSummary: this.changeSummary.slice(),
      policyVersion: this.policyVersion,
    });
    if (!decision.agreed) {
      return false;
    }
    return true;
  }

  /** 弹窗同意回调（由 components/privacy-dialog 的 agreePrivacyAuthorization 按钮触发）。 */
  async onDialogAgree(scene: ConsentScene, buttonId: string): Promise<void> {
    const effective = this.effectiveScene(scene);
    try {
      const result = await this.submitAgreement(effective);
      if (!result.ok) {
        this.logger.warn('上报同意失败：' + result.consentId);
      }
    } catch (e) {
      this.logger.warn('上报同意异常：' + String(e));
    }
    this.resolveNativeAuthorization();
    this.settleDialog({ agreed: true, buttonId, event: 'agree' });
  }

  /** 弹窗拒绝回调。 */
  onDialogReject(buttonId: string): void {
    this.settleDialog({ agreed: false, buttonId, event: 'reject' });
  }

  /** 指引版本变更时，重新授权一律按 version_update 场景上报。 */
  effectiveScene(scene: ConsentScene): ConsentScene {
    return this.needReconsent ? 'version_update' : scene;
  }

  private settleDialog(decision: DialogDecision): void {
    const resolve = this.dialogResolve;
    this.dialogResolve = null;
    this.dialogPromise = null;
    this.bus.hide();
    if (resolve) resolve(decision);
  }

  private resolveNativeAuthorization(): void {
    const resolve = this.pendingNativeResolve;
    this.pendingNativeResolve = null;
    if (resolve) resolve({ event: 'agree', buttonId: 'agree-privacy-authorization' });
  }

  /** 打开微信隐私协议页（wx.openPrivacyContract）。 */
  openPrivacyContract(wxApi: WxPrivacySurface): void {
    wxApi.openPrivacyContract({
      success: () => this.logger.info('wx.openPrivacyContract 打开成功'),
      fail: (err) => this.logger.warn('wx.openPrivacyContract 打开失败：' + JSON.stringify(err)),
    });
  }

  private presentDialog(request: DialogRequest): Promise<DialogDecision> {
    if (this.dialogPromise) return this.dialogPromise;
    this.bus.show(request);
    this.dialogPromise = new Promise<DialogDecision>((resolve) => {
      this.dialogResolve = resolve;
    });
    return this.dialogPromise;
  }

  private readPrivacySetting(wxApi: WxPrivacySurface): Promise<PrivacySetting> {
    return new Promise<PrivacySetting>((resolve) => {
      wxApi.getPrivacySetting({
        success: (res) =>
          resolve({
            needAuthorization: !!(res && res.needAuthorization),
            needPrivacyAuthorization: !!(res && res.needPrivacyAuthorization),
          }),
        fail: () => resolve({ needAuthorization: false, needPrivacyAuthorization: false }),
      });
    });
  }
}

export const PRIVACY_CONSENT_API = PRIVACY_API;