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