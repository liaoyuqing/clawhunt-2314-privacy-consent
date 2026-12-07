import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PrivacyApiClient } from "../api/privacy-client";
import { createMemoryStore } from "../utils/consent-store";
import { PrivacyDialogBus } from "../utils/privacy-dialog-bus";
import { PrivacyGuard, safeEventSummary, safeId, type GuardLogger } from "../utils/privacy-guard";
import type { DialogDecision } from "../utils/privacy-types";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";

/**
 * 卸载结算 / 同意竞态 / 日志脱敏：三块断言都写成连续块，便于整段引用复核。
 * 生产语义见 utils/privacy-guard.ts 的 reportAgreement 与 dispose 注释。
 */
function createDeferredApi() {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let posts = 0;
  const api: PrivacyApiClient = {
    getPolicyCurrent: async () => ({
      version: "2026.12.01",
      srcVersion: "privacy-policy-source-2026.12.01",
      releasedAt: "2026-12-01T00:00:00+08:00",
      updatedAt: "2026-12-01T00:00:00.000Z",
      title: "会员空间隐私保护指引",
      summary: "",
      changeSummary: [],
      fullText: "",
    }),
    getConsentStatus: async () => ({
      consented: false,
      consentVersion: null,
      currentPolicyVersion: "2026.12.01",
      need_reconsent: false,
    }),
    submitConsent: async (input) => {
      posts += 1;
      await gate;
      return {
        ok: true,
        consentId: "consent-race",
        action: "agree",
        scene: input.scene,
        policyVersion: "2026.12.01",
        agreedAt: "2026-12-08T00:00:00.000Z",
      };
    },
  };
  return { api, release: () => release(), posts: () => posts };
}

function createOfficialGuard(api: PrivacyApiClient) {
  const logs: string[] = [];
  const logger: GuardLogger = {
    info: (message) => logs.push("info " + message),
    warn: (message) => logs.push("warn " + message),
  };
  const bus = new PrivacyDialogBus();
  const guard = new PrivacyGuard({ api, store: createMemoryStore(), logger, dialogBus: bus });
  return { guard, bus, logs };
}

describe("official 模式卸载结算：用户已点同意不降级，未作答按拒绝 fail-closed", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    resetPrivacyUsage();
    wxMock = installWxMock({ hasOfficialEvent: true, nativeAgreeSupported: true });
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("同意后上报未决期间页面卸载：官方结算恰一次 agree，绝不降级成 disagree", async () => {
    const deferred = createDeferredApi();
    const { guard, bus } = createOfficialGuard(deferred.api);
    guard.install(wxMock.surface);
    wxMock.triggerNeedPrivacyAuthorizationForCall("chooseMedia", { fail: () => undefined });
    expect(guard.hasPendingNativeResolve()).toBe(true);

    // 用户点「同意并继续」：reportAgreement 先回传平台，再 await 上报（卡在 gate 上）。
    const pending = guard.onDialogAgree("on_demand", "agree-privacy-authorization", "native");
    expect(wxMock.nativeResolutions).toEqual([{ event: "agree", buttonId: "agree-privacy-authorization" }]);
    expect(guard.hasPendingNativeResolve()).toBe(false);

    // 上报还没返回就卸载页面：dispose 看到的 pending 已是 null，不得追加 disagree。
    guard.dispose("page-unload");
    expect(wxMock.nativeResolutions.some((r) => r.event === "disagree")).toBe(false);
    expect(wxMock.officialFailures).toEqual([]);
    expect(bus.getState().visible).toBe(false);

    deferred.release();
    const result = await pending;
    expect(result.ok).toBe(true);
    expect(deferred.posts()).toBe(1);
    expect(wxMock.nativeResolutions).toEqual([{ event: "agree", buttonId: "agree-privacy-authorization" }]);
    expect(guard.getNativeResolutions()).toEqual([{ event: "agree", buttonId: "agree-privacy-authorization" }]);
  });

  it("未作答就卸载：官方结算恰一次 disagree、原生执行 0 次、原调用拿到 fail", () => {
    const deferred = createDeferredApi();
    const { guard, bus } = createOfficialGuard(deferred.api);
    guard.install(wxMock.surface);
    let errMsg = "";
    wxMock.triggerNeedPrivacyAuthorizationForCall("chooseMedia", {
      fail: (err) => {
        errMsg = String(err && err.errMsg);
      },
    });

    guard.dispose("page-unload");

    expect(wxMock.nativeResolutions).toEqual([{ event: "disagree", buttonId: "page-unload" }]);
    expect(wxMock.nativeResolutions.filter((r) => r.event === "agree")).toEqual([]);
    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(wxMock.officialFailures).toEqual(["chooseMedia:fail privacy authorization denied"]);
    expect(errMsg).toBe("chooseMedia:fail privacy authorization denied");
    expect(guard.getNativeResolutions()).toEqual([]);
    expect(guard.hasPendingNativeResolve()).toBe(false);
    expect(bus.getState().visible).toBe(false);
    expect(getPrivacyUsage().consentPosts).toBe(0);
  });

  it("官方事件日志脱敏：白名单摘要只留 api/trigger/scene，userId 与手机号不落日志", () => {
    const deferred = createDeferredApi();
    const { guard, logs } = createOfficialGuard(deferred.api);
    guard.install(wxMock.surface);
    const event = { api: "chooseMedia", trigger: "api", userId: "u-secret-123", phone: "13800000000" };

    wxMock.triggerNeedPrivacyAuthorization(event);

    const line = logs.find((entry) => entry.indexOf("wx.onNeedPrivacyAuthorization 触发") >= 0) || "";
    expect(line).toContain("api=chooseMedia");
    expect(line).toContain("trigger=api");
    expect(line).not.toContain("u-secret-123");
    expect(line).not.toContain("13800000000");
    expect(safeEventSummary(event)).toBe("api=chooseMedia trigger=api");
    expect(safeEventSummary({ openid: "o-1", phone: "13800000000" })).toBe("(no safe fields)");
    expect(safeEventSummary("x")).toBe("(no safe fields)");
    const long = safeEventSummary({ api: "a".repeat(200), trigger: "t".repeat(200), scene: "s".repeat(200) });
    expect(long.length).toBe(120);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("日志净化 safeId：动态标识只保留安全字符", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    resetPrivacyUsage();
    wxMock = installWxMock({ hasOfficialEvent: true, nativeAgreeSupported: true });
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("白名单字符与长度内的标识原样保留，其它一律降级 unknown", () => {
    expect(safeId("agree-privacy-authorization")).toBe("agree-privacy-authorization");
    expect(safeId("page-unload")).toBe("page-unload");
    expect(safeId("activity_signup:A2")).toBe("unknown");
    expect(safeId("page:button")).toBe("unknown");
    expect(safeId("../../etc/passwd")).toBe("unknown");
    expect(safeId("x".repeat(200))).toBe("unknown");
    expect(safeId("line\nbreak")).toBe("unknown");
    expect(safeId("nul\u0000byte")).toBe("unknown");
    expect(safeId("")).toBe("unknown");
    expect(safeId(undefined)).toBe("unknown");
  });

  it("页面卸载日志：路径穿越与超长 buttonId 不落原文，正常 id 保留", () => {
    const first = createOfficialGuard(createDeferredApi().api);
    first.guard.install(wxMock.surface);
    wxMock.triggerNeedPrivacyAuthorizationForCall("chooseMedia", { fail: () => undefined });
    first.guard.dispose("../../etc/passwd");
    const line = first.logs.find((entry) => entry.indexOf("页面卸载未作答") >= 0) || "";
    expect(line).toContain("unknown");
    expect(line).not.toContain("etc/passwd");

    const second = createOfficialGuard(createDeferredApi().api);
    second.guard.install(wxMock.surface);
    wxMock.triggerNeedPrivacyAuthorizationForCall("chooseMedia", { fail: () => undefined });
    const longId = "x".repeat(200);
    second.guard.dispose(longId);
    const longLine = second.logs.find((entry) => entry.indexOf("页面卸载未作答") >= 0) || "";
    expect(longLine).toContain("unknown");
    expect(longLine).not.toContain(longId);

    const third = createOfficialGuard(createDeferredApi().api);
    third.guard.install(wxMock.surface);
    wxMock.triggerNeedPrivacyAuthorizationForCall("chooseMedia", { fail: () => undefined });
    third.guard.dispose("agree-privacy-authorization");
    const normalLine = third.logs.find((entry) => entry.indexOf("页面卸载未作答") >= 0) || "";
    expect(normalLine).toContain("agree-privacy-authorization");

    const fourth = createOfficialGuard(createDeferredApi().api);
    fourth.guard.install(wxMock.surface);
    wxMock.triggerNeedPrivacyAuthorizationForCall("chooseMedia", { fail: () => undefined });
    fourth.guard.dispose("page:button\u0000line\nbreak");
    const hostileLine = fourth.logs.find((entry) => entry.indexOf("页面卸载未作答") >= 0) || "";
    expect(hostileLine).toContain("unknown");
    expect(hostileLine).not.toContain("page:button");
    expect(/[\u0000-\u001f]/.test(hostileLine)).toBe(false);
  });
});

/**
 * 兜底（fallback，monkey-patch wx）模式没有官方 onNeedPrivacyAuthorization：
 * pendingNativeResolve 从未被写入，dispose 不该、也不可能结算任何「平台回调」。
 * 这组用例专门证明兜底模式下的 dispose 是非破坏性的：平台结算 0 次、弹窗以 cancelled 关闭、
 * 原调用由守卫自己的拒绝路径结束、下一次调用仍会重新弹窗。
 */
describe("fallback 模式页面卸载：没有平台回调可结算，绝不结算自建 Promise", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    resetPrivacyUsage();
    // 不提供官方 onNeedPrivacyAuthorization：守卫只能走兜底改写（fallback）分支。
    wxMock = installWxMock({ hasOfficialEvent: false, nativeAgreeSupported: false });
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("兜底模式弹窗后卸载：平台结算 0 次、弹窗以 cancelled 结算、后续调用仍会重新弹窗", async () => {
    const deferred = createDeferredApi();
    const { guard, bus } = createOfficialGuard(deferred.api);
    const status = guard.install(wxMock.surface, wxMock.host);
    expect(status.mode).toBe("fallback");

    const failures: string[] = [];
    // 未同意时调用受控接口：兜底 hook 拦下原生实现，改为弹授权窗。
    wxMock.surface.chooseMedia({ fail: (err) => failures.push(String(err && err.errMsg)) });
    expect(bus.getState().visible).toBe(true);
    expect(bus.getState().request?.apiName).toBe("chooseMedia");
    // 兜底模式从没有官方 resolve 可挂起。
    expect(guard.hasPendingNativeResolve()).toBe(false);
    expect(guard.getNativeResolutions()).toEqual([]);

    const dialogPromise = (guard as unknown as { dialogPromise: Promise<DialogDecision> | null }).dialogPromise;
    expect(dialogPromise).not.toBe(null);
    guard.dispose("page-unload");

    // 弹窗按「用户未作答」以 cancelled 关闭，而不是伪造一次拒绝/同意。
    await expect(dialogPromise).resolves.toEqual({ agreed: false, buttonId: "page-unload", event: "cancelled" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // 平台侧结算次数为 0：兜底模式没有平台回调可结算。
    expect(wxMock.nativeResolutions).toHaveLength(0);
    expect(guard.getNativeResolutions()).toHaveLength(0);
    expect(wxMock.officialFailures).toHaveLength(0);
    expect(guard.hasPendingNativeResolve()).toBe(false);
    expect(bus.getState().visible).toBe(false);

    // 原调用由 hook 自己的拒绝路径收尾（fail 明确、原生实现 0 次、没有任何同意上报）。
    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("privacy guard: chooseMedia 已取消");
    expect(getPrivacyUsage().consentPosts).toBe(0);

    // 幂等：卸载没有把弹窗总线或同意闸门卡死，后续调用仍会重新弹窗。
    wxMock.surface.chooseMedia({ fail: () => undefined });
    expect(bus.getState().visible).toBe(true);
    expect(bus.getState().request?.apiName).toBe("chooseMedia");
  });
});
