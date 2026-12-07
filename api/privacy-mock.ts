import { PRIVACY_API, recordApiCall, type PrivacyTransport, type TransportRequest } from "./privacy-transport";
import type { ConsentStatus, PolicySummary } from "../utils/privacy-types";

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

export const MOCK_POLICY_VERSION = "2026.12.01";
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

/** 全部为虚构数据，不含任何真实个人信息或企业信息。 */
export function createMockPolicy(): PolicySummary {
  return {
    version: MOCK_POLICY_VERSION,
    updatedAt: "2026-12-01",
    title: "会员空间隐私保护指引",
    summary:
      "本指引说明会员空间小程序在收集手机号、相册、摄像头与位置信息时的用途：手机号用于会员身份核验与活动报名联系；相册与摄像头用于发布动态与扫码签到；位置信息用于展示附近的会员空间场地。未经你的同意，我们不会在授权页之前调用上述接口。",
    changeSummary: [
      "新增「扫码签到」会读取摄像头与位置信息的用途说明",
      "细化「发布动态」上传图片与视频的保存范围",
      "明确手机号仅用于报名确认与到店核验",
    ],
    fullText: [
      "一、我们收集的信息",
      "1. 会员身份：昵称、头像、手机号。手机号用于活动报名确认与到店核验，不用于营销外呼。",
      "2. 内容发布：发布动态时选择的图片与视频，仅用于会员空间公开展示。",
      "3. 到店与签到：扫码签到会调用扫码接口与位置接口，用于核验你是否在场馆内。",
      "二、授权时机",
      "首次启动会先展示本指引摘要；你点击「同意并继续」后我们才会记录同意状态。点击「暂不同意」进入受限模式，仅可浏览公开活动列表与常见问题。",
      "三、你的控制权",
      "你可以在「我的 - 隐私设置」中撤回授权，撤回后需重新同意才能使用需要登录的功能。",
      "四、联系方式",
      "如对本指引有疑问，可通过会员空间官方服务渠道联系。",
    ].join("\n"),
  };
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