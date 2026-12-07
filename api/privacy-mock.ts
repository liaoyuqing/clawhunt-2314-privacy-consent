import { PRIVACY_API, recordApiCall, type PrivacyTransport, type TransportRequest } from "./privacy-transport";
import type { ConsentStatus, PolicySummary } from "../utils/privacy-types";
import { clonePolicySnapshot, PRIVACY_POLICY_SNAPSHOT_VERSION } from "../utils/privacy-policy-snapshot";

export interface MockConsentRecord {
  action: string;
  scene: string;
  seq: number;
}

export interface MockPrivacyState {
  policy: PolicySummary;
  status: ConsentStatus;
  consents: MockConsentRecord[];
}

/**
 * mock 场景（供微信开发者工具模拟器复现不同启动状态）：
 * - first_launch：清除数据后的首次启动
 * - need_reconsent：指引版本更新，需要重新同意
 * - granted：已同意且指引版本一致
 * 场景通过本地存储键 clawhunt_privacy_scenario 切换，README 已写明。
 */
export type MockScenario = "first_launch" | "need_reconsent" | "granted";

export const MOCK_SCENARIO_KEY = "clawhunt_privacy_scenario";

export const MOCK_POLICY_VERSION = PRIVACY_POLICY_SNAPSHOT_VERSION;
export const MOCK_OLD_POLICY_VERSION = "2026.11.01";

export function readMockScenario(): MockScenario {
  try {
    const raw = wx.getStorageSync(MOCK_SCENARIO_KEY);
    if (raw === "need_reconsent" || raw === "granted" || raw === "first_launch") return raw;
  } catch (e) {
    /* 无 wx 运行时时按首次启动处理 */
  }
  return "first_launch";
}

export function writeMockScenario(scenario: MockScenario): void {
  try {
    wx.setStorageSync(MOCK_SCENARIO_KEY, scenario);
  } catch (e) {
    /* 忽略 */
  }
}

/** 全部为虚构数据，不含任何真实个人信息或企业信息；与授权页共用同一份打包快照。 */
export function createMockPolicy(): PolicySummary {
  return clonePolicySnapshot();
}

export function createMockState(scenario?: MockScenario): MockPrivacyState {
  const active: MockScenario = scenario || readMockScenario();
  const status: ConsentStatus =
    active === "need_reconsent"
      ? {
          consented: true,
          consentVersion: MOCK_OLD_POLICY_VERSION,
          currentPolicyVersion: MOCK_POLICY_VERSION,
          need_reconsent: true,
        }
      : active === "granted"
        ? {
            consented: true,
            consentVersion: MOCK_POLICY_VERSION,
            currentPolicyVersion: MOCK_POLICY_VERSION,
            need_reconsent: false,
          }
        : {
            consented: false,
            consentVersion: null,
            currentPolicyVersion: MOCK_POLICY_VERSION,
            need_reconsent: false,
          };
  return {
    policy: createMockPolicy(),
    status,
    consents: [],
  };
}

export function createMockTransport(state: MockPrivacyState): PrivacyTransport {
  return {
    async request<T>(req: TransportRequest): Promise<T> {
      const rec = recordApiCall(req);
      if (req.url === PRIVACY_API.policyCurrent) {
        return {
          code: 0,
          message: "ok",
          data: {
            version: state.policy.version,
            updated_at: state.policy.updatedAt,
            title: state.policy.title,
            summary: state.policy.summary,
            change_summary: state.policy.changeSummary,
            full_text: state.policy.fullText,
          },
        } as unknown as T;
      }
      if (req.url === PRIVACY_API.consentStatus) {
        return {
          code: 0,
          message: "ok",
          data: {
            consented: state.status.consented,
            consent_version: state.status.consentVersion,
            current_policy_version: state.status.currentPolicyVersion,
            need_reconsent: state.status.need_reconsent,
          },
        } as unknown as T;
      }
      if (req.url === PRIVACY_API.consents) {
        const action = String((req.data && req.data.action) || "");
        const scene = String((req.data && req.data.scene) || "");
        state.consents.push({ action, scene, seq: rec.seq });
        state.status.consented = action === "agree";
        if (action === "agree") {
          state.status.consentVersion = state.policy.version;
          state.status.need_reconsent = false;
        }
        return {
          code: 0,
          message: "ok",
          data: {
            ok: action === "agree",
            consent_id: "mock-consent-" + rec.seq,
            action,
            scene,
            policy_version: state.policy.version,
            agreed_at: "2026-12-07T01:00:00Z",
          },
        } as unknown as T;
      }
      return { code: 404, message: "未注册的 mock 路由", data: null } as unknown as T;
    },
  };
}