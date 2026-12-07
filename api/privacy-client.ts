import { PRIVACY_API, type ApiEnvelope, type PrivacyTransport } from './privacy-transport';
import type { ConsentReceipt, ConsentScene, ConsentStatus, PolicySummary } from '../utils/privacy-types';

export interface PrivacyApiClient {
  getPolicyCurrent(): Promise<PolicySummary>;
  getConsentStatus(): Promise<ConsentStatus>;
  submitConsent(input: { action: 'agree'; scene: ConsentScene }): Promise<ConsentReceipt>;
}

function unwrap<T>(env: ApiEnvelope<T> | T): T {
  if (env && typeof env === 'object' && 'code' in (env as object) && 'data' in (env as object)) {
    const e = env as ApiEnvelope<T>;
    if (e.code !== 0) throw new Error('隐私接口失败 code=' + e.code + ' message=' + e.message);
    return e.data;
  }
  return env as T;
}

export function createPrivacyApiClient(transport: PrivacyTransport): PrivacyApiClient {
  return {
    async getPolicyCurrent(): Promise<PolicySummary> {
      const data = unwrap(await transport.request<unknown>({ url: PRIVACY_API.policyCurrent, method: 'GET' }));
      const raw = (data || {}) as Record<string, unknown>;
      const changes = Array.isArray(raw.change_summary) ? raw.change_summary.map((x) => String(x)) : [];
      return {
        version: String(raw.version || ''),
        srcVersion: String(raw.src_version || raw.srcVersion || ''),
        releasedAt: String(raw.released_at || raw.releasedAt || ''),
        updatedAt: String(raw.updated_at || raw.updatedAt || ''),
        title: String(raw.title || '会员空间隐私保护指引'),
        summary: String(raw.summary || ''),
        changeSummary: changes,
        fullText: String(raw.full_text || ''),
      };
    },
    async getConsentStatus(): Promise<ConsentStatus> {
      const data = unwrap(await transport.request<unknown>({ url: PRIVACY_API.consentStatus, method: 'GET' }));
      const raw = (data || {}) as Record<string, unknown>;
      return {
        consented: !!raw.consented,
        consentVersion: raw.consent_version ? String(raw.consent_version) : null,
        currentPolicyVersion: String(raw.current_policy_version || ''),
        need_reconsent: !!raw.need_reconsent,
      };
    },
    async submitConsent(input: { action: 'agree'; scene: ConsentScene }): Promise<ConsentReceipt> {
      const data = unwrap(
        await transport.request<unknown>({
          url: PRIVACY_API.consents,
          method: 'POST',
          data: { action: input.action, scene: input.scene },
        }),
      );
      const raw = (data || {}) as Record<string, unknown>;
      return {
        ok: !!raw.ok,
        consentId: String(raw.consent_id || ''),
        action: String(raw.action || input.action),
        scene: (String(raw.scene || input.scene) as ConsentScene),
        policyVersion: raw.policy_version ? String(raw.policy_version) : undefined,
        agreedAt: raw.agreed_at ? String(raw.agreed_at) : undefined,
      };
    },
  };
}
