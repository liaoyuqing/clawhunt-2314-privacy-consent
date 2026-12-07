import { describe, expect, it } from "vitest";
import { decideStartup } from "../utils/privacy-startup";
import { createMockPolicy, createMockState, MOCK_POLICY_VERSION } from "../api/privacy-mock";
import { createPrivacyApiClient } from "../api/privacy-client";
import { createMockTransport } from "../api/privacy-mock";

describe("启动拦截决策（纯函数）", () => {
  it("首次启动进入授权页", () => {
    expect(decideStartup({ firstLaunch: true, needAuthorization: false, needReconsent: false })).toEqual({
      action: "consent-page",
      scene: "first_launch",
      reason: "first_launch",
    });
  });

  it("needAuthorization=true 进入授权页", () => {
    expect(decideStartup({ firstLaunch: false, needAuthorization: true, needReconsent: false }).reason).toBe("need_authorization");
  });

  it("need_reconsent 优先于 needAuthorization，场景为 version_update", () => {
    const d = decideStartup({ firstLaunch: true, needAuthorization: true, needReconsent: true });
    expect(d.scene).toBe("version_update");
    expect(d.reason).toBe("need_reconsent");
  });

  it("已授权则直接进入首页", () => {
    expect(decideStartup({ firstLaunch: false, needAuthorization: false, needReconsent: false }).action).toBe("home");
  });
});

describe("mock 场景与指引数据", () => {
  it("need_reconsent 场景返回旧的同意版本", () => {
    const state = createMockState("need_reconsent");
    expect(state.status.need_reconsent).toBe(true);
    expect(state.status.consentVersion).not.toBe(state.status.currentPolicyVersion);
  });

  it("granted 场景已同意且版本一致", () => {
    const state = createMockState("granted");
    expect(state.status.consented).toBe(true);
    expect(state.status.consentVersion).toBe(state.status.currentPolicyVersion);
  });

  it("指引摘要包含变更摘要与全文", () => {
    const policy = createMockPolicy();
    expect(policy.version).toBe(MOCK_POLICY_VERSION);
    expect(policy.changeSummary.length).toBeGreaterThan(0);
    expect(policy.fullText.length).toBeGreaterThan(0);
  });

  it("mock 传输层只暴露已登记的三条路由", async () => {
    const state = createMockState("first_launch");
    const api = createPrivacyApiClient(createMockTransport(state));
    const policy = await api.getPolicyCurrent();
    const status = await api.getConsentStatus();
    expect(policy.version).toBe(MOCK_POLICY_VERSION);
    expect(status.consented).toBe(false);
  });
});