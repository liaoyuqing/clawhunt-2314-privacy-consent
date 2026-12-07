import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords } from "../api/privacy-transport";
import { createHarness } from "./helpers/harness";
import { installWxMock, PRIVACY_WX_APIS, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { PrivacyConsentRejectedError } from "../utils/privacy-guard";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";

describe("AC5 隐私守卫：chooseMedia 前触发弹窗，同意后原调用继续；拒绝则 reject + toast", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    resetPrivacyUsage();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("守卫在调用 chooseMedia 之前先弹窗，同意后才执行原调用", async () => {
    const h = createHarness();
    let invoked = false;
    const dialogTitles: string[] = [];
    h.bus.subscribe((state) => {
      if (state.visible && state.request) dialogTitles.push(state.request.title);
    });

    const pending = h.guard.runGuarded("chooseMedia", async () => {
      invoked = true;
      return "media-ok";
    });
    await Promise.resolve();

    expect(invoked).toBe(false);
    expect(dialogTitles.length).toBeGreaterThan(0);

    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization");
    const result = await pending;

    expect(result).toBe("media-ok");
    expect(invoked).toBe(true);
  });

  it("拒绝后原调用不执行，抛出拒绝错误并由调用方 toast 提示", async () => {
    const h = createHarness();
    let invoked = false;

    const pending = h.guard.runGuarded("chooseMedia", async () => {
      invoked = true;
      return "media-ok";
    });
    await Promise.resolve();
    h.guard.onDialogReject("reject-privacy-authorization");

    await expect(pending).rejects.toBeInstanceOf(PrivacyConsentRejectedError);
    expect(invoked).toBe(false);
  });

  it("同意后守卫放行：直接调用微信隐私接口", async () => {
    const h = createHarness();
    await h.guard.submitAgreement("on_demand");

    const result = await h.guard.runGuarded("getPhoneNumber", async () => {
      return new Promise<string>((resolve) => {
        (wx as never as { getPhoneNumber: (o: { success: (r: { code: string }) => void }) => void }).getPhoneNumber({
          success: (r) => resolve(r.code),
        });
      });
    });

    expect(result).toBe("mock-getPhoneNumber");
    expect(wxMock.privacyApiCalls).toEqual(["getPhoneNumber"]);
  });

  it("四个受控隐私接口都在守卫清单内", () => {
    expect(PRIVACY_WX_APIS).toEqual(["getPhoneNumber", "chooseMedia", "scanCode", "getLocation"]);
  });

  it("全局 hook 生效时：wx.chooseMedia 在同意前不触达原生实现，同意后原调用继续执行", async () => {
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

    // 弹窗已出现，原始实现未被触达
    expect(h.bus.getState().visible).toBe(true);
    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(getPrivacyUsage().guardedCalls).toBe(0);

    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // 同意后同一调用继续执行到原生实现
    expect(wxMock.privacyApiCalls).toEqual(["chooseMedia"]);
    expect(succeeded).toBe(true);
    expect(getPrivacyUsage().guardedCalls).toBe(1);
    expect(getPrivacyUsage().guardedBreakdown.chooseMedia).toBe(1);
  });

  it("wx.onNeedPrivacyAuthorization 注册后触发会弹自定义授权弹窗", async () => {
    // 该用例验证官方事件主链路：模拟真机环境（提供官方 onNeedPrivacyAuthorization）。
    uninstallWxMock();
    wxMock = installWxMock({ hasOfficialEvent: true });
    const originalChooseMedia = wxMock.surface.chooseMedia;
    const h = createHarness();
    const status = h.guard.install(wxMock.surface);

    expect(status.mode).toBe("official");
    // 官方模式下不替换 wx 上的任何函数，只注册官方事件监听：chooseMedia 仍是原始函数
    expect(wxMock.surface.chooseMedia).toBe(originalChooseMedia);
    expect(status.hooked).toEqual([]);
    expect(wxMock.onNeedPrivacyAuthorizationCalls).toBe(1);

    wxMock.triggerNeedPrivacyAuthorization();
    await Promise.resolve();

    expect(h.bus.getState().visible).toBe(true);
    expect(h.bus.getState().request && h.bus.getState().request!.apiName).toBe("onNeedPrivacyAuthorization");

    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization");
    expect(wxMock.nativeResolutions.length).toBe(1);
    expect(wxMock.nativeResolutions[0].event).toBe("agree");
  });
});