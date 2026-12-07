import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords, getCallsByUrl, PRIVACY_API } from "../api/privacy-transport";
import { writeStoredConsent } from "../utils/consent-store";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";

describe("AC4 版本更新：need_reconsent=true 时弹出「隐私指引已更新」并展示变更摘要", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("need_reconsent=true 时启动即进入版本更新授权页", async () => {
    const h = createHarness();
    // 启动判定只读本地：写入旧版本同意记录即可触发 need_reconsent，不依赖服务端状态。
    writeStoredConsent(h.store, {
      consented: true,
      consentVersion: "2026.11.01",
      scene: "first_launch",
      agreedAt: "2026-11-01T00:00:00Z",
    });

    const decision = await h.guard.boot(wxMock.surface);

    expect(decision.action).toBe("consent-page");
    expect(decision.scene).toBe("version_update");
    expect(decision.reason).toBe("need_reconsent");
    expect(getCallsByUrl(PRIVACY_API.consentStatus)).toHaveLength(0);
  });

  it("版本更新弹窗标题为「隐私指引已更新」且带变更摘要", async () => {
    const h = createHarness();
    await h.guard.loadPolicy();

    const pending = h.guard.ensureConsent("version_update", "version_update");
    await Promise.resolve();

    const state = h.bus.getState();
    expect(state.visible).toBe(true);
    expect(state.request && state.request.title).toBe("隐私指引已更新");
    expect(state.request && state.request.changeSummary.length).toBeGreaterThan(0);
    expect(state.request && state.request.summary).toContain("变更摘要");

    await h.guard.onDialogAgree("version_update", "agree-privacy-authorization");
    expect(await pending).toBe(true);
  });

  it("版本更新场景上报的 scene 为 version_update", async () => {
    const h = createHarness();
    await h.guard.loadPolicy();
    const pending = h.guard.ensureConsent("version_update", "version_update");
    await Promise.resolve();
    await h.guard.onDialogAgree("version_update", "agree-privacy-authorization");
    await pending;

    const calls = getCallsByUrl(PRIVACY_API.consents);
    expect(calls).toHaveLength(1);
    expect(calls[0].data && calls[0].data.scene).toBe("version_update");
  });
});
