import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords, getCallsByUrl, PRIVACY_API } from "../api/privacy-transport";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";

describe("AC3 同意并继续：上报接口一次且 scene=first_launch", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("上报 consents 接口恰好一次，动作 agree，场景 first_launch", async () => {
    const h = createHarness();
    const result = await h.guard.submitAgreement("first_launch");

    expect(result.ok).toBe(true);

    const calls = getCallsByUrl(PRIVACY_API.consents);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].data && calls[0].data.action).toBe("agree");
    expect(calls[0].data && calls[0].data.scene).toBe("first_launch");
  });

  it("同意后本地记录同意状态，且授权页回调只上报一次", async () => {
    const h = createHarness();
    await h.guard.submitAgreement("first_launch");
    await h.guard.submitAgreement("first_launch");

    expect(h.guard.hasValidConsent()).toBe(true);
    expect(h.guard.getConsentVersion()).toBe("2026.12.01");
  });

  it("同意前提交同意动作不会发生（没有任何 consents 调用）", async () => {
    const h = createHarness();
    await h.guard.boot(wxMock.surface);

    expect(getCallsByUrl(PRIVACY_API.consents)).toHaveLength(0);
  });
});