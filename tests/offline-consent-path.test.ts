import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { clearApiCallRecords, getCallsByUrl, PRIVACY_API } from "../api/privacy-transport";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { resetPrivacyUsage } from "../utils/privacy-usage";

const repoRoot = join(__dirname, "..");

describe("离线可复现：不依赖原生 open-type 属性也能产生同意行为", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    resetPrivacyUsage();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("弹窗组件的 open-type 由运行环境能力决定：兜底模式为空，仅保留 JS 入口", () => {
    const wxml = readFileSync(join(repoRoot, "components/privacy-dialog/privacy-dialog.wxml"), "utf8");
    // 不写死 open-type：由 data.openType 按 nativeAgreeSupported 计算，兜底模式为空串。
    expect(wxml).toContain('open-type="{{openType}}"');
    expect(wxml).not.toContain('open-type="agreePrivacyAuthorization"');
    expect(wxml).toContain('bindagreeprivacyauthorization="onAgreeNative"');
    expect(wxml).toContain('bindtap="onAgreeTap"');
  });

  it("JS 同意路径在离线环境直接产生同意：上报一次并放行受控接口", async () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    wxMock.surface.chooseMedia({ success: () => undefined, fail: () => undefined });
    await Promise.resolve();
    await Promise.resolve();
    expect(wxMock.privacyApiCalls).toEqual([]);

    const result = await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");

    expect(result.ok).toBe(true);
    expect(result.consentId).not.toBe("awaiting-native-event");

    const calls = getCallsByUrl(PRIVACY_API.consents);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].data && calls[0].data.action).toBe("agree");
    expect(calls[0].data && calls[0].data.scene).toBe("on_demand");

    await Promise.resolve();
    await Promise.resolve();
    expect(wxMock.privacyApiCalls).toEqual(["chooseMedia"]);
  });

  it("JS 路径与原生路径同时到达时只上报一次", async () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "native");

    expect(getCallsByUrl(PRIVACY_API.consents)).toHaveLength(1);
  });

  it("原生能力可用且确实需要授权时，JS 路径不代用户同意，等待原生事件", async () => {
    uninstallWxMock();
    wxMock = installWxMock({ nativeAgreeSupported: true, needAuthorization: true });
    const h = createHarness({ nativeConfirmDelayMs: 60000 });
    h.guard.install(wxMock.surface, wxMock.host);

    const result = await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");

    expect(result.consentId).toBe("awaiting-native-event");
    expect(getCallsByUrl(PRIVACY_API.consents)).toHaveLength(0);

    const native = await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "native");
    expect(native.ok).toBe(true);
    expect(getCallsByUrl(PRIVACY_API.consents)).toHaveLength(1);
  });

  it("授权页同时具备 JS 同意入口与原生事件入口，open-type 由探测结果决定", () => {
    const wxml = readFileSync(join(repoRoot, "pages/privacy/consent/index.wxml"), "utf8");
    const ts = readFileSync(join(repoRoot, "pages/privacy/consent/index.ts"), "utf8");
    expect(wxml).toContain('open-type="{{openType}}"');
    expect(wxml).not.toContain('open-type="agreePrivacyAuthorization"');
    expect(wxml).toContain('bindagreeprivacyauthorization="onAgreePrivacyAuthorization"');
    expect(wxml).toContain('bindtap="onAgreeTap"');
    expect(ts).toContain("prepareAgreeButton");
    expect(ts).toContain("completeAgree");
    expect(ts).toContain("onAgreeTap");
    expect(ts).toContain("onAgreePrivacyAuthorization");
  });
});
