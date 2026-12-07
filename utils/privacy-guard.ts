import type { PrivacyApiClient } from '../api/privacy-client';
import { PRIVACY_API } from '../api/privacy-transport';
import {
  clearStoredConsent,
  readStoredConsent,
  writeStoredConsent,
  type KeyValueStore,
} from './consent-store';
import { PrivacyDialogBus, privacyDialogBus } from './privacy-dialog-bus';
import {
  installPrivacyHooks,
  restorePrivacyHooks,
  type ControlledApiHost,
  type HookedApiSnapshot,
} from './privacy-hook';
import { recordConsentPost, recordGuardedCall, recordMetadataRead } from './privacy-usage';
import { decideStartup } from './privacy-startup';
import { PRIVACY_POLICY_SNAPSHOT } from './privacy-policy-snapshot';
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

/**
 * 守卫内部定时器的注入点：生产环境用全局 setTimeout，
 * 单元测试可传入假时钟，确定性地断言原生确认计时路径。
 */
export interface GuardTimers {
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(handle: number): void;
}

const defaultTimers: GuardTimers = {
  setTimeout(handler: () => void, ms: number): number {
    const handle = setTimeout(handler, ms) as unknown as { unref?: () => void };
    // Node 测试环境里不让未触发的超时挂着进程；小程序环境没有 unref，跳过即可。
    if (handle && typeof handle.unref === 'function') handle.unref();
    return handle as unknown as number;
  },
  clearTimeout(handle: number): void {
    clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
  },
};

const silentLogger: GuardLogger = {
  info: () => undefined,
  warn: () => undefined,
};

/** wx.chooseMedia 的业务参数；守卫包装只接管回调，其余字段原样透传。 */
export interface ChooseMediaOptions {
  count?: number;
  mediaType?: Array<'image' | 'video' | 'mix'>;
  sourceType?: Array<'album' | 'camera'>;
  maxDuration?: number;
  camera?: 'back' | 'front';
  success?: (res: ChooseMediaResult) => void;
  fail?: (err: { errMsg?: string }) => void;
  complete?: () => void;
  /* 微信接口允许业务继续透传其它字段，守卫原样转交 */
  [key: string]: unknown;
}

export interface ChooseMediaResult {
  tempFiles?: Array<{ tempFilePath?: string; size?: number }>;
  type?: string;
  [key: string]: unknown;
}

/** 供测试注入的 wx 表面，避免单元测试依赖真实小程序运行时。 */
export interface WxPrivacySurface {
  getPrivacySetting(opts: { success: (res: PrivacySetting) => void; fail?: (err: unknown) => void }): void;
  /** 官方隐私授权事件：真机 / 新基础库才有；离线或旧基础库可能缺席，故为可选。 */
  onNeedPrivacyAuthorization?(cb: (resolve: (arg: { event: string; buttonId: string }) => void, event: unknown) => void): void;
  offNeedPrivacyAuthorization?(cb: unknown): void;
  showToast(opts: { title: string; icon?: string; duration?: number }): void;
  openPrivacyContract(opts?: { success?: (res: unknown) => void; fail?: (err: unknown) => void }): void;
  /** 该运行环境是否支持原生 agreePrivacyAuthorization 按钮能力 */
  canIUse?(schema: string): boolean;
  /** 受控接口：显式包装器在调用点拦截，不依赖官方事件是否派发。 */
  chooseMedia?(opts: ChooseMediaOptions): void;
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
  /**
   * 真机上 JS 点击后等待原生 agreePrivacyAuthorization 事件的时长（毫秒）。
   * 超时后用 wx.getPrivacySetting 复核：原生同意后 needAuthorization 变为 false。
   */
  nativeConfirmDelayMs?: number;
  /** 定时器注入点：默认用全局 setTimeout，单测可注入假时钟。 */
  timers?: GuardTimers;
}

const API_LABELS: Record<GuardedApiName, string> = {
  getPhoneNumber: '获取手机号',
  chooseMedia: '选择图片或视频',
  scanCode: '扫码',
  getLocation: '获取位置信息',
};

/** 官方事件日志只允许出现的字段：都是基础库给的平台枚举，不含用户标识。 */
const SAFE_EVENT_FIELDS = ['api', 'trigger', 'scene'] as const;
/** 单个字段的截断长度。 */
const SAFE_EVENT_VALUE_MAX = 40;
/** 整条摘要的截断长度。 */
const SAFE_EVENT_SUMMARY_MAX = 120;

/**
 * 官方事件的白名单摘要（日志脱敏用）。
 *
 * 官方事件对象由基础库传入、字段随版本变化，可能夹带 openid / userId / 手机号等
 * 用户标识。日志只取 api / trigger / scene 三个平台枚举字符串，其余字段一律丢弃，
 * 再截断到 120 字符：既够复核「事件来自哪个接口、什么触发方式」，又不会把用户
 * 信息写进日志。
 */
export function safeEventSummary(event: unknown): string {
  const source = event && typeof event === 'object' ? (event as Record<string, unknown>) : {};
  const parts: string[] = [];
  for (const key of SAFE_EVENT_FIELDS) {
    const value = source[key];
    if (typeof value !== 'string' || value.length === 0) continue;
    parts.push(key + '=' + value.slice(0, SAFE_EVENT_VALUE_MAX));
  }
  const summary = parts.length ? parts.join(' ') : '(no safe fields)';
  return summary.length > SAFE_EVENT_SUMMARY_MAX
    ? summary.slice(0, SAFE_EVENT_SUMMARY_MAX - 1) + '…'
    : summary;
}

/** 日志里允许出现的动态标识字符集：字母、数字、下划线、点、连字符（不含冒号等分隔符）。 */
const SAFE_ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * 日志净化：buttonId / 页面路径等动态值只保留安全字符且长度受限，
 * 不匹配（路径穿越、空白、换行、超长）一律降级为 'unknown'。
 *
 * 这些值来自基础库或页面调用方，不是用户身份，但可能夹带内部组件标识
 * 或构造过的换行，直接拼进日志会污染日志行；因此日志侧一律过这个函数，
 * 原始值仍按协议原样回传给平台，不改调用语义。
 */
export function safeId(value: unknown): string {
  return typeof value === 'string' && SAFE_ID_PATTERN.test(value) ? value : 'unknown';
}

/**
 * 隐私守卫工作模式：
 * - official：运行环境提供官方 wx.onNeedPrivacyAuthorization，只注册官方事件监听，
 *   不替换 wx 上的任何函数；隐私接口的拦截与事件触发由基础库在调用点完成（真机 / 新基础库）；
 * - fallback：没有官方事件能力（mock / 离线 / 旧基础库），才兜底改写受控接口；
 * - none：既没有官方事件，也没有可兜底改写的接口。
 */
export type HookMode = 'official' | 'fallback' | 'none';

/** 受控接口 hook 状态：记录当前工作模式与改写情况。 */
export interface HookStatus {
  /** 当前工作模式：official 官方事件优先 / fallback 兜底改写 / none */
  mode: HookMode;
  /** 已改写并生效的受控接口 */
  hooked: GuardedApiName[];
  /** 当前运行环境没有该 wx 方法（无需改写） */
  absent: GuardedApiName[];
  /** 存在但该运行环境不允许改写的接口 */
  failed: GuardedApiName[];
  /** 受控接口总数 */
  total: number;
}

/**
 * 隐私守卫（本单核心机制）。
 *
 * 放行语义是 fail-closed：任何一处判定读不到「有效的用户同意」，都按未同意处理，
 * 受控隐私接口（chooseMedia / getPhoneNumber / scanCode / getLocation）绝不触达原生实现。
 *
 * 官方事件（wx.onNeedPrivacyAuthorization）路径上，平台把 resolve 交给守卫后，
 * 原 wx 调用要等这个 resolve 才会结束。因此守卫持有 resolve 期间必须是「可结算」的：
 * - 用户点「同意并继续」→ resolve({ event: 'agree' }) 放行原调用；
 * - 用户点「暂不同意」→ resolve({ event: 'disagree' }) 让原调用 fail；
 * - 页面卸载 / 小程序 onHide → dispose() 仍按拒绝结算（同样的 disagree），
 *   绝不把只置空当作结算，否则原调用会永久 pending；也绝不 resolve agree。
 *
 * 兜底（fallback，monkey-patch wx）模式没有「平台回调」这回事：pendingNativeResolve
 * 只在官方事件回调里被写入，兜底模式恒为 null，所以 dispose 在兜底模式下只关闭
 * 弹窗、清计时器，绝不结算任何自建 Promise（见 settlePlatformPendingOnUnload）。
 */
export class PrivacyGuard {
  private readonly api: PrivacyApiClient;
  private readonly store: KeyValueStore;
  private readonly logger: GuardLogger;
  private readonly bus: PrivacyDialogBus;
  private readonly nativeConfirmDelayMs: number;
  private readonly timers: GuardTimers;
  private consentVersion: string | null = null;
  private policyVersion = PRIVACY_POLICY_SNAPSHOT.version;
  private policySummary = '';
  /** 指引版本变更标记：boot 时由本地同意记录与打包快照版本比对得出，决定重新授权场景。 */
  private needReconsent = false;
  private changeSummary: string[] = [];
  /**
   * 平台交给我们的官方授权回调（官方签名第一个参数）。
   * **唯一的写入点是 install() 里注册的 wx.onNeedPrivacyAuthorization 回调**；
   * 兜底（monkey-patch wx）模式从不注册该事件，因此这里在兜底模式下恒为 null——
   * 即兜底模式根本不存在「平台回调」可结算，dispose 也不会去结算自建的 Promise。
   */
  private pendingNativeResolve: ((arg: { event: string; buttonId: string }) => void) | null = null;
  private dialogPromise: Promise<DialogDecision> | null = null;
  private dialogResolve: ((decision: DialogDecision) => void) | null = null;
  private nativeHandler: ((resolve: (arg: { event: string; buttonId: string }) => void, event: unknown) => void) | null = null;
  private installed = false;
  private wxApi: WxPrivacySurface | null = null;
  private hookHost: ControlledApiHost | null = null;
  private hookSnapshots: HookedApiSnapshot[] = [];
  private hookFailures: GuardedApiName[] = [];
  private hookAbsent: GuardedApiName[] = [];
  /** 当前工作模式：official 官方事件优先 / fallback 兜底改写 / none */
  private hookMode: HookMode = 'none';
  /** 同一轮授权里同意只上报一次：JS 路径与原生事件路径共用这个闸门。 */
  private agreementReported = false;
  /** 当前弹窗是否已经结算（同意或拒绝各一次）。 */
  private dialogSettled = false;
  /** 原生实现真正被触达时的通知（页面用它显示「原调用已执行」）。 */
  private passthroughListeners: Array<(apiName: GuardedApiName) => void> = [];
  /** 官方事件 resolve 的记录：每次放行原调用都会追加一条。 */
  private nativeResolutions: Array<{ event: string; buttonId: string }> = [];
  /** 官方事件 resolve 时的通知（页面用它显示「原调用已放行」）。 */
  private nativeResolveListeners: Array<(arg: { event: string; buttonId: string }) => void> = [];
  /** 该运行环境是否支持原生 agreePrivacyAuthorization 能力 */
  private nativeAgreeSupported = false;
  /** 真机上等待原生确认的定时器（可注入时钟） */
  private nativeConfirmTimer: number | null = null;

  constructor(options: PrivacyGuardOptions) {
    this.api = options.api;
    this.store = options.store;
    this.logger = options.logger || silentLogger;
    this.bus = options.dialogBus || privacyDialogBus;
    this.nativeConfirmDelayMs = options.nativeConfirmDelayMs === undefined ? 1200 : options.nativeConfirmDelayMs;
    this.timers = options.timers || defaultTimers;
    // 离线兜底：弹窗摘要先用打包快照，保证任何页面的授权弹窗在未联网时也有内容。
    // 远端最新指引只在用户同意后由授权页刷新，绝不参与同意前的渲染。
    // 当前指引版本同样以打包快照为准，启动判定不再向服务端读取同意状态。
    this.policyVersion = PRIVACY_POLICY_SNAPSHOT.version;
    this.policySummary = PRIVACY_POLICY_SNAPSHOT.summary;
    this.changeSummary = PRIVACY_POLICY_SNAPSHOT.changeSummary.slice();
  }

  /**
   * 按运行环境能力装配守卫：有官方 wx.onNeedPrivacyAuthorization 时只注册官方事件监听，
   * 不替换 wx 上的任何函数（mode=official）；没有官方能力时才用 host 兜底改写受控接口
   * （mode=fallback）；两者都不具备时 mode=none，仅保留显式 runGuarded。
   */
  install(wxApi: WxPrivacySurface, host?: ControlledApiHost): HookStatus {
    this.wxApi = wxApi;
    this.nativeAgreeSupported = typeof wxApi.canIUse === 'function'
      ? !!wxApi.canIUse('button.open-type.agreePrivacyAuthorization')
      : false;
    // 特性探测：运行环境是否真的提供官方 wx.onNeedPrivacyAuthorization（可调用即视为官方能力）。
    const hasOfficial = typeof wxApi.onNeedPrivacyAuthorization === 'function';
    if (hasOfficial && !this.installed) {
      this.installed = true;
      this.nativeHandler = (resolveToPlatform, event) => {
        // 官方签名是 (resolve, event)：第一个参数只用于把授权结果回传平台，
        // 调用时必须传 { event: 'agree' | 'disagree', buttonId }；本回调不返回
        // 任何 Promise，也没有 reject —— 它不是自造的 Promise 协议。
        this.pendingNativeResolve = resolveToPlatform;
        // 日志脱敏：不打印事件原文（可能含 openid / userId / 手机号），只打白名单摘要。
        this.logger.info('wx.onNeedPrivacyAuthorization 触发：' + safeEventSummary(event));
        // 每次判定都现读同意状态，不跨调用缓存；读取异常按未同意处理（fail-closed）。
        if (this.safeHasValidConsent()) {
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
        // 事件已到达、我们手里握着 resolve：只挂起等待，由用户在模态弹窗里选
        // 「同意并继续」或「暂不同意」；这里不倒计时，也不静默替用户拒绝。
      };
      if (typeof wxApi.onNeedPrivacyAuthorization === 'function') {
        wxApi.onNeedPrivacyAuthorization(this.nativeHandler);
      }
    }
    if (hasOfficial) {
      // 真机 / 新基础库：官方事件为主链路，绝不安装任何 wx 钩子。
      this.hookMode = 'official';
    } else if (host) {
      // mock / 离线 / 旧基础库：没有官方能力，才兜底改写受控接口。
      this.installHooks(host);
      this.hookMode = this.hookSnapshots.length ? 'fallback' : 'none';
    } else {
      this.hookMode = 'none';
    }
    return this.hookStatus();
  }

  /**
   * 全局改写受控隐私接口：保存原生实现并换上守卫实现。
   * 返回被成功改写的接口清单；uninstallHooks 会把原实现原样还原。
   */
  installHooks(host: ControlledApiHost): HookedApiSnapshot[] {
    // 幂等：同一宿主重复 install 不重复包装。
    if (this.hookHost === host && this.hookSnapshots.length) return this.hookSnapshots;
    if (this.hookHost && this.hookHost !== host) this.uninstallHooks();
    this.hookHost = host;
    const result = installPrivacyHooks(host, {
      // fail-closed：同意状态读取异常一律按「未同意」处理。
      hasValidConsent: () => this.safeHasValidConsent(),
      requestConsent: (apiName) => this.ensureConsent(apiName, 'on_demand'),
      onAllowed: (apiName) => {
        recordGuardedCall(apiName);
        this.notifyPassthrough(apiName);
      },
      onRejected: (apiName) => {
        this.logger.warn('受控接口未获授权已取消：' + apiName);
        this.toast('未同意隐私授权，已取消');
      },
    });
    this.hookSnapshots = result.snapshots;
    this.hookFailures = result.failed;
    this.hookAbsent = result.absent;
    this.logger.info(
      '受控接口全局改写：已改写 ' +
        this.hookSnapshots.map((s) => s.name).join(',') +
        '；运行环境不存在 ' +
        this.hookAbsent.join(',') +
        '；改写失败 ' +
        this.hookFailures.join(',')
    );
    return this.hookSnapshots;
  }

  /** 还原被改写的受控接口：把原生实现写回全局 wx。 */
  uninstallHooks(): void {
    if (!this.hookHost) return;
    restorePrivacyHooks(this.hookHost, this.hookSnapshots);
    this.logger.info('受控接口已还原为原生实现：' + this.hookSnapshots.map((s) => s.name).join(','));
    this.hookSnapshots = [];
    this.hookFailures = [];
    this.hookAbsent = [];
    this.hookHost = null;
    if (this.hookMode === 'fallback') this.hookMode = 'none';
  }

  /** hook 状态：哪些受控接口已被全局接管。 */
  hookStatus(): HookStatus {
    return {
      mode: this.hookMode,
      hooked: this.hookSnapshots.map((s) => s.name),
      absent: this.hookAbsent.slice(),
      failed: this.hookFailures.slice(),
      total: this.hookSnapshots.length + this.hookFailures.length + this.hookAbsent.length,
    };
  }

  uninstall(wxApi: WxPrivacySurface): void {
    if (this.nativeHandler && wxApi.offNeedPrivacyAuthorization) {
      wxApi.offNeedPrivacyAuthorization(this.nativeHandler);
    }
    // 卸载时若还有等待中的官方回调，按拒绝结束，避免调用方永远等不到结果。
    this.rejectNativeAuthorization('guard-uninstalled');
    this.nativeHandler = null;
    this.installed = false;
    this.wxApi = null;
    this.uninstallHooks();
  }

  /** 启动拦截：首页渲染前决定是否先进入授权页。 */
  async boot(wxApi: WxPrivacySurface): Promise<StartupDecision> {
    const setting = await this.readPrivacySetting(wxApi);
    const stored = readStoredConsent(this.store);
    const firstLaunch = !stored && !this.store.get('clawhunt_privacy_launched');
    this.store.set('clawhunt_privacy_launched', '1');
    // 结构性保证：启动判定只读本地存储与打包快照，同意前不发起任何 HTTP / wx.request。
    // 需要与服务端对齐时，只在 submitAgreement 成功之后异步同步一次（失败静默）。
    this.policyVersion = PRIVACY_POLICY_SNAPSHOT.version;
    const needReconsent = !!stored && !!stored.consentVersion && this.policyVersion !== stored.consentVersion;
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

  /**
   * fail-closed 版本：读取同意状态时任何异常都按「未同意」处理。
   * 守卫的每个放行判定都走这里，避免状态读取异常被当成「已同意」。
   */
  safeHasValidConsent(): boolean {
    try {
      return this.hasValidConsent();
    } catch (e) {
      this.logger.warn('读取同意状态异常，按未同意处理：' + String(e));
      return false;
    }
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
      // 同意已经落库、上报已经完成；此后的服务端状态同步只用于对齐，失败不影响本地状态。
      this.syncConsentStatusAfterAgreement();
    }
    return { ok: receipt.ok, consentId: receipt.consentId };
  }

  /**
   * 同意成功后的服务端状态同步：fire-and-forget，不阻塞 UI，失败只记日志。
   * 这是唯一的 consents/status 读取点，启动路径绝不调用。
   */
  private syncConsentStatusAfterAgreement(): void {
    try {
      void this.api
        .getConsentStatus()
        .then((status) => {
          recordMetadataRead();
          this.logger.info(
            '同意后同步服务端状态：consented=' + (status.consented ? 'true' : 'false') +
              ' version=' + status.currentPolicyVersion,
          );
        })
        .catch((e) => {
          this.logger.warn('同意后同步服务端状态失败（忽略）：' + String(e));
        });
    } catch (e) {
      this.logger.warn('同意后同步服务端状态异常（忽略）：' + String(e));
    }
  }

  /** 撤回授权（隐私设置页用）。 */
  revoke(): void {
    clearStoredConsent(this.store);
    this.consentVersion = null;
  }

  /**
   * 兼容入口：仍可显式包裹受控调用。
   * 全局 hook 才是主防线，这里只作为兜底（例如某运行环境不允许改写 wx）。
   */
  async runGuarded<T>(apiName: GuardedApiName, invoke: () => Promise<T>): Promise<T> {
    const allowed = await this.ensureConsent(apiName, 'on_demand');
    if (!allowed) {
      throw new PrivacyConsentRejectedError(apiName);
    }
    // 全局 hook 已接管该接口时，由 hook 统一计数，避免同一次调用被记两次。
    if (!this.isHooked(apiName)) {
      recordGuardedCall(apiName);
    }
    return invoke();
  }

  /**
   * 订阅「原生实现被触达」事件：全局 hook 放行到原生实现时回调一次。
   * 页面用它判断「同意后原调用确实继续执行」。
   */
  onNativePassthrough(listener: (apiName: GuardedApiName) => void): () => void {
    this.passthroughListeners.push(listener);
    return () => {
      this.passthroughListeners = this.passthroughListeners.filter((l) => l !== listener);
    };
  }

  private notifyPassthrough(apiName: GuardedApiName): void {
    this.passthroughListeners.slice().forEach((l) => {
      try {
        l(apiName);
      } catch (e) {
        /* 监听器异常不影响放行 */
      }
    });
  }

  /** 该受控接口是否已被全局 hook 接管。 */
  isHooked(apiName: GuardedApiName): boolean {
    return this.hookSnapshots.some((s) => s.name === apiName);
  }

  /** 页面进入前判断：受限模式下需要重新授权的入口用它来决定是否弹窗。 */
  async ensureConsent(apiName: string, scene: ConsentScene): Promise<boolean> {
    // fail-closed：同意状态读取异常时不得视为已同意。
    if (this.safeHasValidConsent()) return true;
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

  /**
   * 受控 chooseMedia 的调用点包装：先走 ensureConsent，未同意则弹窗并挂起，
   * 同意后才调用原生 chooseMedia；拒绝时抛 PrivacyConsentRejectedError，原生实现 0 次。
   *
   * 这是 AC5 的主路径，不依赖平台是否派发 wx.onNeedPrivacyAuthorization：
   * 官方事件即使一直不来，包装器也能保证调用前先出现授权弹窗。
   */
  async guardedChooseMedia(options: ChooseMediaOptions): Promise<ChooseMediaResult> {
    const allowed = await this.ensureConsent('chooseMedia', 'on_demand');
    if (!allowed) {
      throw new PrivacyConsentRejectedError('chooseMedia');
    }
    const wxApi = this.wxApi;
    if (!wxApi || typeof wxApi.chooseMedia !== 'function') {
      throw new Error('当前运行环境不支持 chooseMedia');
    }
    // 兜底模式由 hook 统一计数；official / none 模式在这里补记一次。
    if (!this.isHooked('chooseMedia')) {
      recordGuardedCall('chooseMedia');
    }
    return new Promise<ChooseMediaResult>((resolve, reject) => {
      wxApi.chooseMedia!({
        ...options,
        success: (res) => resolve(res),
        fail: (err) => reject(err),
      });
    });
  }

  /**
   * 弹窗同意回调：JS 路径（bindtap）与原生事件路径（agreeprivacyauthorization）都走这里。
   * 同一弹窗内只会上报一次。
   */
  async onDialogAgree(
    scene: ConsentScene,
    buttonId: string,
    source: 'js' | 'native' = 'js'
  ): Promise<{ ok: boolean; consentId: string }> {
    if (source === 'native') {
      this.clearNativeConfirmTimer();
      return this.reportAgreement(scene, buttonId);
    }
    const wxApi = this.wxApi;
    if (!this.nativeAgreeSupported || !wxApi) {
      // 离线 / 单元测试环境没有原生能力：由 JS 路径直接产生同意行为。
      this.logger.info('JS 同意路径（无原生能力环境）直接上报同意');
      return this.reportAgreement(scene, buttonId);
    }
    let setting: PrivacySetting = { needAuthorization: false, needPrivacyAuthorization: false };
    try {
      setting = await this.readPrivacySetting(wxApi);
    } catch (e) {
      setting = { needAuthorization: false, needPrivacyAuthorization: false };
    }
    if (!setting.needAuthorization) {
      // 能力可用但当前不需要授权：平台不会再触发 bindagreeprivacyauthorization，
      // 只等原生回调会永远等不到，因此由 JS 路径完成同意。
      this.logger.info('JS 同意路径：当前无需原生授权，直接上报同意');
      return this.reportAgreement(scene, buttonId);
    }
    // 真机上确实需要授权时以原生 agreePrivacyAuthorization 事件为准：
    // 用户在微信隐私弹窗点「拒绝」时该事件不会到达，JS 路径不得替他同意。
    this.logger.info('JS 同意路径已登记，等待原生 agreePrivacyAuthorization 事件');
    this.startNativeConfirmTimer(scene, buttonId);
    return { ok: false, consentId: 'awaiting-native-event' };
  }

  /**
   * 真机兜底：原生事件迟迟没有到达时用 wx.getPrivacySetting 复核。
   * 原生同意后 needAuthorization 变为 false；仍然为 true 说明用户没有同意。
   */
  private startNativeConfirmTimer(scene: ConsentScene, buttonId: string): void {
    this.clearNativeConfirmTimer();
    this.nativeConfirmTimer = this.timers.setTimeout(() => {
      this.nativeConfirmTimer = null;
      if (this.agreementReported || this.dialogSettled) return;
      const wxApi = this.wxApi;
      if (!wxApi) return;
      this.readPrivacySetting(wxApi).then((setting) => {
        if (this.agreementReported || this.dialogSettled) return;
        if (setting.needAuthorization) {
          this.logger.info('原生确认超时且仍未同意：按拒绝处理');
          this.onDialogReject(buttonId);
          return;
        }
        void this.reportAgreement(scene, buttonId);
      });
    }, this.nativeConfirmDelayMs);
  }

  private clearNativeConfirmTimer(): void {
    if (this.nativeConfirmTimer !== null) {
      this.timers.clearTimeout(this.nativeConfirmTimer);
      this.nativeConfirmTimer = null;
    }
  }

  /**
   * 只结算「平台注册的官方回调」，兜底模式恒为空操作。
   *
   * 边界是结构性的，不靠调用方自觉：
   * - pendingNativeResolve 唯一的写入点是 install() 里注册的官方事件回调
   *   （wx.onNeedPrivacyAuthorization 的 handler，官方签名是 (resolve, event)）；
   * - 兜底（monkey-patch wx）模式从不注册该事件、也从不写这个字段，所以它恒为 null：
   *   本方法在兜底模式下第一行就 return，绝不会把兜底模式自建的 Promise / 弹窗 promise
   *   当成「原生回调」去结算——那样才会是破坏性副作用；
   * - 官方模式下的结算语义见 dispose 的注释（未作答 → disagree、已同意 → agree、
   *   重复调用幂等：resolve 置空之后不会再结算）。
   */
  private settlePlatformPendingOnUnload(buttonId: string): void {
    if (!this.pendingNativeResolve) return;
    if (this.agreementReported) {
      // 用户已点同意：按同意结算，绝不降级（平台放行以用户点击为准）。
      this.resolveNativeAuthorization();
      return;
    }
    const resolve = this.pendingNativeResolve;
    this.pendingNativeResolve = null;
    try {
      resolve({ event: 'disagree', buttonId });
    } catch (e) {
      this.logger.warn('页面卸载按拒绝结算异常：' + String(e));
    }
    this.logger.warn('页面卸载未作答，按拒绝结算（fail-closed）：' + safeId(buttonId));
  }

  /**
   * 页面卸载 / 小程序 onHide 时的清理：清掉确认计时器、关闭未结算弹窗，
   * 并把手里挂起的官方 resolve 结算掉（结算逻辑见 settlePlatformPendingOnUnload）。
   *
   * 分两种情形，**只看用户有没有做出决定**：
   * - 用户还没作答（agreementReported=false）：按拒绝结算 { event: 'disagree' }。
   *   官方 resolve 一旦挂起，平台要等到它被调用才会结束这次隐私接口调用
   *   （chooseMedia 等）；只置空不结算，原调用会永远停在 pending——既没成功
   *   也没失败。用户没有同意，就按拒绝结算，这是 fail-closed。
   * - 用户已经点了「同意并继续」（agreementReported=true）：按同意结算。
   *   reportAgreement 在 await 上报**之前**就已经把用户的同意回传给平台并置空了
   *   pendingNativeResolve，正常情况下这里根本走不到；真走到了也绝不把已经
   *   点击的同意降级成 disagree，否则平台会 fail 掉用户明确同意过的调用。
   * 两种情况都不伪造用户选择：弹窗侧未作答时以 cancelled 关闭、已同意时以 agree
   * 关闭。重复调用幂等（resolve 已置空后不会再结算）。
   */
  dispose(buttonId = 'page-unload'): void {
    this.clearNativeConfirmTimer();
    this.settlePlatformPendingOnUnload(buttonId);
    if (this.dialogPromise) {
      this.dialogSettled = true;
      this.settleDialog(
        this.agreementReported
          ? { agreed: true, buttonId, event: 'agree' }
          : { agreed: false, buttonId, event: 'cancelled' }
      );
    }
  }

  /** 是否仍握着一个未结算的官方 resolve（页面卸载后应为 false）。 */
  hasPendingNativeResolve(): boolean {
    return this.pendingNativeResolve !== null;
  }

  /** 主动结束手里握着的官方 resolve（用户拒绝 / 撤销 / 销毁），迟到的同意不会再放行。 */
  private rejectNativeAuthorization(buttonId: string): void {
    const resolve = this.pendingNativeResolve;
    this.pendingNativeResolve = null;
    if (!resolve) return;
    try {
      resolve({ event: 'disagree', buttonId });
    } catch (e) {
      this.logger.warn('官方事件拒绝路径 resolve 异常：' + String(e));
    }
  }

  /** 真正上报一次同意（JS 路径与原生事件路径共用，保证只上报一次）。 */
  private async reportAgreement(scene: ConsentScene, buttonId: string): Promise<{ ok: boolean; consentId: string }> {
    if (this.agreementReported) {
      return { ok: this.hasValidConsent(), consentId: 'already-reported' };
    }
    // 同意闸门：同一轮只允许一个通道完成上报（原生回调或 JS 点击）。
    this.agreementReported = true;
    // 顺序是有意的（竞态修复）：先拿到「用户点了同意」这个事实，并**立刻**把它回传
    // 平台（resolveNativeAuthorization 会置空 pendingNativeResolve），再去 await 上报。
    // 平台放行以用户点击为准，上报只是业务留痕。这样上报进行中页面被卸载时，
    // dispose() 看到的 pendingNativeResolve 已经是 null，绝不会把用户已点击的同意
    // 降级成 disagree；上报失败也只记日志、不回滚用户决定。
    this.resolveNativeAuthorization();
    const effective = this.effectiveScene(scene);
    let result = { ok: false, consentId: '' };
    try {
      result = await this.submitAgreement(effective);
      if (!result.ok) {
        this.logger.warn('上报同意失败：' + result.consentId);
      }
    } catch (e) {
      this.logger.warn('上报同意异常：' + String(e));
    }
    this.settleDialog({ agreed: true, buttonId, event: 'agree' });
    return result;
  }

  /** 弹窗拒绝回调。 */
  onDialogReject(buttonId: string): void {
    if (this.dialogSettled) return;
    this.dialogSettled = true;
    this.clearNativeConfirmTimer();
    // 用户点了「暂不同意」：官方事件来不及到达也必须结束等待，否则原调用会一直挂着。
    this.rejectNativeAuthorization(buttonId);
    this.settleDialog({ agreed: false, buttonId, event: 'reject' });
  }

  /**
   * 重置同意闸门：授权页在 onLoad 时调用，
   * 保证「JS 点击路径」与「原生事件路径」中先到的那一个完成上报。
   */
  resetAgreementGate(): void {
    this.agreementReported = false;
    this.dialogSettled = false;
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
    const arg = { event: 'agree', buttonId: 'agree-privacy-authorization' };
    this.nativeResolutions.push(arg);
    if (resolve) resolve(arg);
    this.nativeResolveListeners.slice().forEach((l) => {
      try {
        l(arg);
      } catch (e) {
        /* 监听器异常不影响放行 */
      }
    });
  }

  /**
   * 订阅官方事件的 resolve 通知：官方事件模式下，resolve 之后原调用才会继续。
   */
  onNativeResolve(listener: (arg: { event: string; buttonId: string }) => void): () => void {
    this.nativeResolveListeners.push(listener);
    return () => {
      this.nativeResolveListeners = this.nativeResolveListeners.filter((l) => l !== listener);
    };
  }

  /** 官方事件的 resolve 记录（用于取证断言「原调用已被放行」）。 */
  getNativeResolutions(): Array<{ event: string; buttonId: string }> {
    return this.nativeResolutions.slice();
  }

  /** 打开微信隐私协议页（wx.openPrivacyContract）。 */
  openPrivacyContract(wxApi: WxPrivacySurface): void {
    wxApi.openPrivacyContract({
      success: () => this.logger.info('wx.openPrivacyContract 打开成功'),
      fail: (err) => this.logger.warn('wx.openPrivacyContract 打开失败：' + String(err)),
    });
  }

  private presentDialog(request: DialogRequest): Promise<DialogDecision> {
    if (this.dialogPromise) return this.dialogPromise;
    this.agreementReported = false;
    this.dialogSettled = false;
    // nativeAgreeSupported 决定弹窗按钮是否带 open-type，兜底模式下必须为空。
    this.bus.show({ ...request, nativeAgreeSupported: this.nativeAgreeSupported });
    this.dialogPromise = new Promise<DialogDecision>((resolve) => {
      this.dialogResolve = resolve;
    });
    return this.dialogPromise;
  }

  private toast(title: string): void {
    if (!this.wxApi) return;
    try {
      this.wxApi.showToast({ title, icon: 'none' });
    } catch (e) {
      /* 提示失败不影响流程 */
    }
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
