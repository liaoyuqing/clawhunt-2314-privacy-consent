import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeStoredConsent } from "../utils/consent-store";
import type { GuardTimers } from "../utils/privacy-guard";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";

/** 可注入的假时钟：只登记回调，由用例决定推进多少，证明守卫不靠倒计时结束等待。 */
function createFakeClock() {
  let seq = 0;
  const tasks = new Map<number, { handler: () => void; ms: number }>();
  const timers: GuardTimers = {
    setTimeout(handler: () => void, ms: number): number {
      const id = ++seq;
      tasks.set(id, { handler, ms });
      return id;
    },
    clearTimeout(handle: number): void {
      tasks.delete(handle);
    },
  };
  return {
    timers,
    pending(): number {
      return tasks.size;
    },
    advance(ms: number): void {
      for (const [id, task] of Array.from(tasks.entries())) {
        task.ms -= ms;
        if (task.ms <= 0) {
          tasks.delete(id);
          task.handler();
        }
      }
    },
  };
}

describe("official 模式：官方事件只挂起，不自动结算；页面卸载按拒绝结算（fail-closed）", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    resetPrivacyUsage();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  function officialHarness() {
    wxMock = installWxMock({ hasOfficialEvent: true, nativeAgreeSupported: true });
    const clock = createFakeClock();
    const h = createHarness({ timers: clock.timers });
    h.guard.install(wxMock.surface);
    return { h, clock };
  }

  it("事件到达后时钟推进 10 秒：resolve 一次都没被调用，弹窗仍在等用户选择", () => {
    const { h, clock } = officialHarness();
    wxMock.triggerNeedPrivacyAuthorization();
    expect(h.guard.hasPendingNativeResolve()).toBe(true);
    // 事件到达只挂起 resolve，不注册任何倒计时。
    expect(clock.pending()).toBe(0);

    clock.advance(10000);

    expect(wxMock.nativeResolutions).toEqual([]);
    expect(h.bus.getState().visible).toBe(true);
    expect(h.bus.getState().request?.apiName).toBe("onNeedPrivacyAuthorization");
    expect(getPrivacyUsage().consentPosts).toBe(0);
    expect(h.guard.hasValidConsent()).toBe(false);
  });

  it("dispose()：仍挂起的官方 resolve 按拒绝结算恰一次，原调用拿到 fail 而不是永久 pending，且幂等", () => {
    const { h } = officialHarness();
    let failure = "";
    wxMock.triggerNeedPrivacyAuthorizationForCall("chooseMedia", {
      fail: (err) => {
        failure = String(err && err.errMsg);
      },
    });
    expect(h.guard.hasPendingNativeResolve()).toBe(true);

    h.guard.dispose();

    // fail-closed：挂起的 resolve 必须按拒绝结算一次，否则原调用会永远等不到结果。
    expect(wxMock.nativeResolutions).toEqual([{ event: "disagree", buttonId: "page-unload" }]);
    expect(h.guard.hasPendingNativeResolve()).toBe(false);
    expect(h.bus.getState().visible).toBe(false);
    // 原 wx 调用拿到 fail：调用方不再挂起，也没有被伪造成成功。
    expect(failure).toBe("chooseMedia:fail privacy authorization denied");
    expect(wxMock.officialFailures).toEqual(["chooseMedia:fail privacy authorization denied"]);
    expect(wxMock.privacyApiCalls).toEqual([]);
    // 绝不 resolve agree：守卫自己的放行记录里一条都没有。
    expect(h.guard.getNativeResolutions()).toEqual([]);
    expect(getPrivacyUsage().consentPosts).toBe(0);
    expect(h.logs).toContain("warn 页面卸载未作答，按拒绝结算（fail-closed）：page-unload");

    h.guard.dispose();
    expect(wxMock.nativeResolutions).toHaveLength(1);
    expect(h.guard.hasPendingNativeResolve()).toBe(false);

    // 再次挂起后按调用方传入的 buttonId 结算（小程序 onHide → app-hide）。
    wxMock.triggerNeedPrivacyAuthorizationForCall("getPhoneNumber", { fail: () => undefined });
    expect(h.guard.hasPendingNativeResolve()).toBe(true);
    h.guard.dispose("app-hide");
    expect(wxMock.nativeResolutions[1]).toEqual({ event: "disagree", buttonId: "app-hide" });
    expect(h.logs).toContain("warn 页面卸载未作答，按拒绝结算（fail-closed）：app-hide");
  });

  it("用户点「暂不同意」：恰一次 { disagree, buttonId }，dispose 不再追加", () => {
    const { h } = officialHarness();
    wxMock.triggerNeedPrivacyAuthorization();

    h.guard.onDialogReject("reject-privacy-authorization");

    expect(wxMock.nativeResolutions).toEqual([
      { event: "disagree", buttonId: "reject-privacy-authorization" },
    ]);
    expect(h.guard.hasPendingNativeResolve()).toBe(false);

    h.guard.dispose();
    expect(wxMock.nativeResolutions).toHaveLength(1);
  });

  it("已同意时 ensureConsent 直接放行：不弹窗、不触发官方事件", async () => {
    const { h } = officialHarness();
    writeStoredConsent(h.store, {
      consented: true,
      consentVersion: "2026.12.01",
      scene: "first_launch",
      agreedAt: "2026-12-07T00:00:00.000Z",
    });

    const allowed = await h.guard.ensureConsent("chooseMedia", "on_demand");

    expect(allowed).toBe(true);
    expect(h.bus.getState().visible).toBe(false);
    expect(wxMock.nativeResolutions).toEqual([]);
    expect(getPrivacyUsage().consentPosts).toBe(0);
  });
});
