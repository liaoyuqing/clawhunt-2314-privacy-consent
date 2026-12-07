import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords, countApiCalls, getApiCallRecords, PRIVACY_API } from "../api/privacy-transport";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";

describe("AC1 首次启动拦截：同意前首页不调用任何隐私接口", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    resetPrivacyUsage();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("首次启动判定为进入授权页，且首页渲染前没有任何隐私接口调用", async () => {
    const h = createHarness();
    const decision = await h.guard.boot(wxMock.surface);

    expect(decision.action).toBe("consent-page");
    expect(decision.scene).toBe("first_launch");
    expect(decision.reason).toBe("first_launch");

    const calls = getApiCallRecords();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(PRIVACY_API.consentStatus);
    expect(calls[0].url).not.toBe(PRIVACY_API.consents);
    expect(countApiCalls(PRIVACY_API.consents)).toBe(0);
  });

  it("同意前不调用任何微信隐私接口（getPhoneNumber/chooseMedia/scanCode/getLocation）", async () => {
    const h = createHarness();
    await h.guard.boot(wxMock.surface);

    expect(wxMock.privacyApiCalls).toEqual([]);
    const usage = getPrivacyUsage();
    expect(usage.guardedCalls).toBe(0);
    expect(usage.consentPosts).toBe(0);
  });

  it("wx.getPrivacySetting 返回 needAuthorization=true 时同样先进入授权页", async () => {
    uninstallWxMock();
    wxMock = installWxMock({ needAuthorization: true });
    const h = createHarness();
    const decision = await h.guard.boot(wxMock.surface);

    expect(decision.action).toBe("consent-page");
    expect(decision.reason).toBe("need_authorization");
    expect(countApiCalls(PRIVACY_API.consents)).toBe(0);
  });

  it("已授权且指引版本一致时直接进入首页", async () => {
    const h = createHarness();
    h.state.status.consented = true;
    h.state.status.consentVersion = "2026.12.01";
    await h.guard.submitAgreement("first_launch");
    const decision = await h.guard.boot(wxMock.surface);

    expect(decision.action).toBe("home");
    expect(decision.reason).toBe("granted");
  });
});