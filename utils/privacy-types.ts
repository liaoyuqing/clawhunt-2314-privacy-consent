export type ConsentScene = 'first_launch' | 'version_update' | 'on_demand';

export type GuardedApiName =
  | 'getPhoneNumber'
  | 'chooseMedia'
  | 'scanCode'
  | 'getLocation';

export interface PolicySummary {
  version: string;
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

/**
 * 弹窗同意按钮的 open-type：只有原生能力可用时才返回 agreePrivacyAuthorization，
 * 兜底 / 离线 / 单元测试环境返回空串，按钮退化成普通按钮，避免双重处理。
 */
export function dialogOpenType(nativeAgreeSupported: boolean | undefined): string {
  return nativeAgreeSupported ? 'agreePrivacyAuthorization' : '';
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
