export type ConsentScene = 'first_launch' | 'version_update' | 'on_demand';

export type GuardedApiName =
  | 'getPhoneNumber'
  | 'chooseMedia'
  | 'scanCode'
  | 'getLocation';

export interface PolicySummary {
  version: string;
  /** 快照来源版本（仓库内打包指引的源版本标识，不来自网络）。 */
  srcVersion: string;
  /** 快照发布时间（ISO 字符串；与 updatedAt 一起提示快照新鲜度）。 */
  releasedAt: string;
  updatedAt: string;
  title: string;
  summary: string;
  changeSummary: string[];
  fullText: string;
}

export interface ConsentStatus {
  consented: boolean;
  consentVersion: string | null;
  currentPolicyVersion: string;
  need_reconsent: boolean;
}

export interface ConsentReceipt {
  ok: boolean;
  consentId: string;
  action: string;
  scene: ConsentScene;
  policyVersion?: string;
  agreedAt?: string;
}

export type StartupReason =
  | 'first_launch'
  | 'need_authorization'
  | 'need_reconsent'
  | 'granted';

export interface StartupDecision {
  action: 'consent-page' | 'home';
  scene?: ConsentScene;
  reason: StartupReason;
}

export interface DialogRequest {
  apiName: string;
  scene: ConsentScene;
  title: string;
  summary: string;
  changeSummary: string[];
  policyVersion: string;
  /** 当前运行环境是否支持原生 agreePrivacyAuthorization 按钮能力（决定弹窗是否带 open-type）。 */
  nativeAgreeSupported?: boolean;
}

/** 探测 open-type 所需的最小 wx 能力面，便于单元测试注入。 */
export interface PrivacyOpenTypeProbe {
  canIUse?(schema: string): boolean;
  getPrivacySetting(opts: {
    success: (res: PrivacySetting) => void;
    fail?: (err: unknown) => void;
  }): void;
}

/**
 * 弹窗同意按钮的 open-type：必须同时满足「基础库支持原生按钮」与
 * 「当前确实需要隐私授权」两个条件，才绑定 agreePrivacyAuthorization。
 *
 * 只判断 canIUse 不够：若本地已有有效同意，平台不会再触发
 * bindagreeprivacyauthorization，按钮会永远等不到回调。此时返回空串，
 * 按钮退化为普通 bindtap，由 JS 路径完成同意。
 *
 * 探测失败、超时或 wx 能力缺失一律按 false 处理（不绑 open-type）。
 */
export async function dialogOpenType(
  nativeAgreeSupported: boolean | undefined,
  probe?: PrivacyOpenTypeProbe
): Promise<string> {
  if (!nativeAgreeSupported) return '';
  let api: PrivacyOpenTypeProbe | undefined = probe;
  if (!api) {
    try {
      api = (wx as unknown as PrivacyOpenTypeProbe) || undefined;
    } catch (e) {
      api = undefined;
    }
  }
  if (!api || typeof api.getPrivacySetting !== 'function') return '';
  try {
    const needAuthorization = await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean): void => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      api!.getPrivacySetting({
        success: (res) => finish(!!(res && res.needAuthorization)),
        fail: () => finish(false),
      });
    });
    return needAuthorization ? 'agreePrivacyAuthorization' : '';
  } catch (e) {
    return '';
  }
}

export interface DialogDecision {
  agreed: boolean;
  buttonId?: string;
  event?: string;
}

export interface PrivacySetting {
  needAuthorization: boolean;
  needPrivacyAuthorization: boolean;
}
