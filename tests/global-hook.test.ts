import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";
import { CONTROLLED_WX_APIS } from "../utils/privacy-hook";

describe("全局隐私守卫 hook：受控接口在同意前不触达原生实现，同意后透传", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    resetPrivacyUsage();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("install 会把四个受控接口全部改写，并记录改写清单", () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    const status = h.guard.hookStatus();
    expect(status.hooked.slice().sort()).toEqual(CONTROLLED_WX_APIS.slice().sort());
    expect(status.failed).toEqual([]);
    expect(status.absent).toEqual([]);
    expect(status.total).toBe(4);
  });

  it("未同意时调用受控接口：原生实现未被触达，弹窗出现且受控调用计数为 0", async () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    let failed = false;
    wxMock.surface.chooseMedia({
      success: () => undefined,
      fail: () => {
        failed = true;
      },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(getPrivacyUsage().guardedCalls).toBe(0);
    expect(h.bus.getState().visible).toBe(true);
    expect(h.bus.getState().request && h.bus.getState().request!.apiName).toBe("chooseMedia");
    expect(failed).toBe(false);
  });

  it("拒绝授权：原生实现仍未触达，调用方收到 fail 回调并给出 toast", async () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    let failErr: { errMsg?: string } | null = null;
    wxMock.surface.chooseMedia({
      success: () => undefined,
      fail: (err) => {
        failErr = err;
      },
    });
    await Promise.resolve();
    await Promise.resolve();

    h.guard.onDialogReject("reject-privacy-authorization");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(getPrivacyUsage().guardedCalls).toBe(0);
    expect(failErr).not.toBeNull();
    expect(wxMock.toasts.length).toBeGreaterThan(0);
  });

  it("同意后同一受控接口确实透传到原生实现（业务侧无需 runGuarded）", async () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    let succeeded = false;
    wxMock.surface.chooseMedia({
      success: (res) => {
        succeeded = res.code === "mock-chooseMedia";
      },
      fail: () => undefined,
    });
    await Promise.resolve();
    await Promise.resolve();

    // 离线环境：JS 同意路径直接产生同意行为
    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(wxMock.privacyApiCalls).toEqual(["chooseMedia"]);
    expect(succeeded).toBe(true);
    expect(getPrivacyUsage().guardedCalls).toBe(1);
    expect(getPrivacyUsage().guardedBreakdown.chooseMedia).toBe(1);
  });

  it("四个受控接口在同意前都拦住，同意后都放行到各自原生实现", async () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    for (const name of CONTROLLED_WX_APIS) {
      (wxMock.surface as unknown as Record<string, (o: unknown) => void>)[name]({ success: () => undefined });
    }
    await Promise.resolve();
    await Promise.resolve();

    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(getPrivacyUsage().guardedCalls).toBe(0);

    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(wxMock.privacyApiCalls.slice().sort()).toEqual(CONTROLLED_WX_APIS.slice().sort());
    expect(getPrivacyUsage().guardedCalls).toBe(4);
  });

  it("改写后受控接口已不是原生实现，uninstallHooks 后原样还原", () => {
    const original = wxMock.surface.chooseMedia;
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    expect(wxMock.surface.chooseMedia).not.toBe(original);
    expect(h.guard.hookStatus().hooked).toContain("chooseMedia");

    h.guard.uninstallHooks();

    expect(h.guard.hookStatus().hooked).toEqual([]);
    expect(wxMock.surface.chooseMedia).toBe(original);

    wxMock.surface.chooseMedia({ success: () => undefined });
    expect(wxMock.privacyApiCalls).toEqual(["chooseMedia"]);
  });
});
