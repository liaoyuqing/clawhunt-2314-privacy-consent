import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { OFFICIAL_EVENT_TIMEOUT_MS, type GuardTimers } from "../utils/privacy-guard";
import { dialogOpenType } from "../utils/privacy-types";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";

/** 可注入的假时钟：只登记回调，由用例决定何时到期，保证超时路径可确定性断言。 */
function createFakeTimers() {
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
    delays(): number[] {
      return Array.from(tasks.values()).map((t) => t.ms);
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

describe("official 模式超时 fail-closed 与弹窗 open-type 条件绑定", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    resetPrivacyUsage();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  function officialHarness() {
    wxMock = installWxMock({ hasOfficialEvent: true, nativeAgreeSupported: true });
    const clock = createFakeTimers();
    const h = createHarness({ timers: clock.timers });
    const status = h.guard.install(wxMock.surface);
    return { h, clock, status };
  }

  it("官方事件到达后用户始终不确认：超时把等待中的 resolve 以 disagree 结束，不产生任何同意", () => {
    const { h, clock, status } = officialHarness();
    expect(status.mode).toBe("official");

    wxMock.triggerNeedPrivacyAuthorization();
    expect(h.bus.getState().visible).toBe(true);
    expect(clock.delays()).toEqual([OFFICIAL_EVENT_TIMEOUT_MS]);

    clock.advance(OFFICIAL_EVENT_TIMEOUT_MS - 1);
    expect(wxMock.nativeResolutions).toEqual([]);

    clock.advance(1);
    expect(wxMock.nativeResolutions.map((r) => r.event)).toEqual(["disagree"]);
    // 守卫没有记录任何一次「agree」放行，也没有上报同意。
    expect(h.guard.getNativeResolutions()).toEqual([]);
    expect(getPrivacyUsage().consentPosts).toBe(0);
    expect(h.guard.hasValidConsent()).toBe(false);
    expect(h.logs.some((l) => l.includes("official event timeout，按拒绝处理"))).toBe(true);
    // 弹窗结算为拒绝，页面不会停在等待态。
    expect(h.bus.getState().visible).toBe(false);
    expect(clock.pending()).toBe(0);
  });

  it("超时之后迟到的授权结果：不重复 resolve、不放行、不落库", async () => {
    const { h, clock } = officialHarness();
    wxMock.triggerNeedPrivacyAuthorization();
    clock.advance(OFFICIAL_EVENT_TIMEOUT_MS);
    expect(wxMock.nativeResolutions).toHaveLength(1);

    const late = await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "native");
    expect(late.ok).toBe(false);
    expect(late.consentId).toBe("official-timeout-expired");

    clock.advance(OFFICIAL_EVENT_TIMEOUT_MS * 4);
    // 仍然只有超时那一次 resolve，且为 disagree。
    expect(wxMock.nativeResolutions.map((r) => r.event)).toEqual(["disagree"]);
    expect(h.guard.getNativeResolutions()).toEqual([]);
    expect(getPrivacyUsage().consentPosts).toBe(0);
    expect(h.guard.hasValidConsent()).toBe(false);
    expect(h.logs.some((l) => l.includes("忽略迟到的授权结果"))).toBe(true);
  });

  it("官方事件在超时前完成同意：正常放行，定时器被清除且不再触发", async () => {
    const { h, clock } = officialHarness();
    wxMock.triggerNeedPrivacyAuthorization();

    const result = await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "native");
    expect(result.ok).toBe(true);
    expect(wxMock.nativeResolutions.map((r) => r.event)).toEqual(["agree"]);
    expect(h.guard.getNativeResolutions()).toEqual([{ event: "agree", buttonId: "agree-privacy-authorization" }]);
    expect(clock.pending()).toBe(0);

    clock.advance(OFFICIAL_EVENT_TIMEOUT_MS * 2);
    expect(wxMock.nativeResolutions).toHaveLength(1);
    expect(h.logs.some((l) => l.includes("official event timeout"))).toBe(false);
  });

  it("兜底 / 离线模式：弹窗数据不带原生授权能力，open-type 为空", async () => {
    wxMock = installWxMock({ hasOfficialEvent: false });
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    const pending = h.guard.ensureConsent("chooseMedia", "on_demand");
    await Promise.resolve();

    const request = h.bus.getState().request;
    expect(request).not.toBeNull();
    expect(request && request.nativeAgreeSupported).toBe(false);
    expect(dialogOpenType(request ? request.nativeAgreeSupported : undefined)).toBe("");
    expect(dialogOpenType(true)).toBe("agreePrivacyAuthorization");

    const wxml = readFileSync(join(process.cwd(), "components/privacy-dialog/privacy-dialog.wxml"), "utf8");
    expect(wxml).toContain('open-type="{{openType}}"');
    expect(wxml).not.toContain('open-type="agreePrivacyAuthorization"');

    h.guard.onDialogReject("reject-privacy-authorization");
    await expect(pending).resolves.toBe(false);
  });

  it("超时不会永久锁死：平台再次发起授权请求时重新计时并可正常同意", async () => {
    const { h, clock } = officialHarness();
    wxMock.triggerNeedPrivacyAuthorization();
    clock.advance(OFFICIAL_EVENT_TIMEOUT_MS);
    expect(wxMock.nativeResolutions.map((r) => r.event)).toEqual(["disagree"]);

    wxMock.triggerNeedPrivacyAuthorization();
    expect(h.bus.getState().visible).toBe(true);
    expect(clock.pending()).toBe(1);

    const result = await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "native");
    expect(result.ok).toBe(true);
    expect(wxMock.nativeResolutions.map((r) => r.event)).toEqual(["disagree", "agree"]);
  });

  it("授权页 onLoad 重置闸门后，超时标记不再拦住新一轮同意", async () => {
    const { h, clock } = officialHarness();
    wxMock.triggerNeedPrivacyAuthorization();
    clock.advance(OFFICIAL_EVENT_TIMEOUT_MS);
    expect(h.guard.getNativeResolutions()).toEqual([]);

    // 授权页 onLoad 会调用 resetAgreementGate：新一轮授权的同意必须能正常上报。
    h.guard.resetAgreementGate();
    const result = await h.guard.onDialogAgree("first_launch", "agree-privacy-authorization", "native");
    expect(result.ok).toBe(true);
    expect(h.logs.some((l) => l.includes("忽略迟到的授权结果"))).toBe(false);
  });

  it("用户在弹窗点「暂不同意」：官方 resolve 立即以 disagree 结束，不会挂死", () => {
    const { h, clock } = officialHarness();
    wxMock.triggerNeedPrivacyAuthorization();
    expect(clock.pending()).toBe(1);

    h.guard.onDialogReject("cancel-privacy-authorization");

    expect(wxMock.nativeResolutions).toEqual([
      { event: "disagree", buttonId: "cancel-privacy-authorization" },
    ]);
    expect(h.guard.getNativeResolutions()).toEqual([]);
    expect(clock.pending()).toBe(0);
    expect(h.bus.getState().visible).toBe(false);
  });
});
