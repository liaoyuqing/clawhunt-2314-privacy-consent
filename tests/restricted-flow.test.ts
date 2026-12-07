import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearApiCallRecords, countApiCalls, PRIVACY_API } from "../api/privacy-transport";
import { createHarness, type Harness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import {
  installPageRecorder,
  instantiatePage,
  type PageConfig,
  type PageInstance,
} from "./helpers/page-harness";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";
import type { PrivacyService } from "../services/privacy-service";

/**
 * AC2 的离线可复现流程：暂不同意 → 受限模式只放行公开内容 →
 * 点需授权入口重新弹窗且不跳转 → 弹窗同意后原意图继续 → 全程不调用受控隐私接口。
 * 全部使用 mock wx 表面与假时钟，不依赖真机、不依赖网络。
 */
describe("AC2 受限模式完整流程（暂不同意 → 受限浏览 → 入口再弹窗 → 同意后继续）", () => {
  let wxMock: WxMock;
  let h: Harness;
  let service: PrivacyService;
  let setPrivacyService: (s: PrivacyService | null) => void;
  let homeConfig: PageConfig;
  let consentConfig: PageConfig;

  beforeAll(async () => {
    // Page(...) 在页面模块求值时调用，所以必须先装记录器再动态 import。
    const captured = installPageRecorder();
    await import("../pages/index/index");
    await import("../pages/privacy/consent/index");
    setPrivacyService = (await import("../services/privacy-service")).setPrivacyService;
    homeConfig = captured[0];
    consentConfig = captured[1];
  });

  beforeEach(() => {
    vi.useFakeTimers();
    clearApiCallRecords();
    resetPrivacyUsage();
    wxMock = installWxMock();
    h = createHarness();
    service = {
      guard: h.guard,
      mockState: h.state,
      logger: { info: () => undefined, warn: () => undefined },
      privacyMode: "fallback",
      decision: null,
      bootPromise: Promise.resolve(null),
    };
    setPrivacyService(service);
  });

  afterEach(() => {
    setPrivacyService(null);
    vi.useRealTimers();
    uninstallWxMock();
  });

  /** 以受限态落到 pages/index/index：onLoad 不跳授权页，直接渲染首页。 */
  async function enterHome(): Promise<PageInstance> {
    const home = instantiatePage(homeConfig);
    await home.onLoad();
    return home;
  }

  it("①「暂不同意」结算后：受限模式为真，回到 pages/index/index 仍是受限态且不跳授权页", async () => {
    // 授权页真实路径：onLoad 重置闸门，onDecline 进入受限模式。
    const consent = instantiatePage(consentConfig);
    consent.onLoad({ scene: "first_launch" });
    consent.onDecline();

    expect(h.guard.hasValidConsent()).toBe(false);
    // 产品当前实现：暂不同意后落到受限活动列表（与真机 ac2 录屏一致）。
    expect(wxMock.relaunches).toEqual(["/pages/activity/list/index?mode=restricted"]);

    // 从受限列表回到首页：页面栈为 pages/index/index，且首页不再弹授权页。
    const home = await enterHome();
    expect(home.data.booting).toBe(false);
    expect(home.data.mode).toBe("restricted");
    expect(wxMock.relaunches.some((url) => url.indexOf("/pages/privacy/consent/index") === 0)).toBe(false);
  });

  it("② 受限模式放行公开活动列表与常见问题：navigateTo 目标正确", async () => {
    const home = await enterHome();
    expect(home.data.mode).toBe("restricted");

    home.goActivityList();
    home.goFaq();

    expect(wxMock.navigations).toEqual(["/pages/activity/list/index", "/pages/faq/index"]);
  });

  it("③ 受限模式点「活动报名」：呈现授权弹窗且没有任何跳转", async () => {
    const home = await enterHome();
    const pending = home.goSignup();
    await Promise.resolve();

    const state = h.bus.getState();
    expect(state.visible).toBe(true);
    expect(state.request?.apiName).toBe("activity_signup");
    expect(state.request?.scene).toBe("on_demand");
    expect(wxMock.navigations).toHaveLength(0);

    // 关掉弹窗，避免挂起的 ensureConsent 影响后续断言。
    h.guard.onDialogReject("reject-privacy-authorization");
    await pending;
    expect(wxMock.navigations).toHaveLength(0);
  });

  it("④ 弹窗同意后原意图继续：跳转登记页并完成一次上报", async () => {
    const home = await enterHome();
    const pending = home.goSignup();
    await Promise.resolve();
    expect(getPrivacyUsage().consentPosts).toBe(0);

    const result = await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    expect(result.ok).toBe(true);
    await pending;

    expect(wxMock.navigations).toEqual(["/pages/activity/signup/index"]);
    expect(h.bus.getState().visible).toBe(false);
    expect(h.guard.hasValidConsent()).toBe(true);
    expect(home.data.mode).toBe("normal");
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(countApiCalls(PRIVACY_API.consents)).toBe(1);
  });

  it("⑤ 全程受控隐私接口 0 次，同意上报只在同意之后出现且恰好 1 次", async () => {
    const home = await enterHome();
    home.goActivityList();
    const pending = home.goSignup();
    await Promise.resolve();

    // 同意之前：受控接口一次都没被调用，也没有同意上报。
    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(getPrivacyUsage().guardedCalls).toBe(0);
    expect(getPrivacyUsage().consentPosts).toBe(0);

    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    await pending;

    // 同意之后：仍然没有触达受控接口（本流程只浏览 + 跳页），上报恰好 1 次。
    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(getPrivacyUsage().guardedCalls).toBe(0);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(wxMock.toasts.map((t) => t.title)).not.toContain("需要同意隐私授权后使用");
  });

  it("⑥ 同一入口被拒绝后可再次触发授权：弹窗重新出现，同意后才跳转与上报", async () => {
    const home = await enterHome();

    // 第一次触发：弹窗出现，点「暂不同意」关闭。
    const first = home.goSignup();
    await Promise.resolve();
    expect(h.bus.getState().visible).toBe(true);
    expect(h.bus.getState().request?.apiName).toBe("activity_signup");
    expect(h.bus.getState().request?.scene).toBe("on_demand");
    h.guard.onDialogReject("reject-privacy-authorization");
    await first;
    expect(h.bus.getState().visible).toBe(false);
    expect(wxMock.navigations).toHaveLength(0);
    expect(getPrivacyUsage().consentPosts).toBe(0);

    // 第二次触发：必须重新弹出，而不是被上一轮结算结果吞掉。
    const second = home.goSignup();
    await Promise.resolve();
    expect(h.bus.getState().visible).toBe(true);
    expect(h.bus.getState().request?.apiName).toBe("activity_signup");
    expect(h.bus.getState().request?.scene).toBe("on_demand");
    expect(wxMock.navigations).toHaveLength(0);
    expect(getPrivacyUsage().consentPosts).toBe(0);

    // 第二次弹窗里同意：原意图继续，且只上报一次。
    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    await second;
    expect(wxMock.navigations).toEqual(["/pages/activity/signup/index"]);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(wxMock.privacyApiCalls).toEqual([]);
  });
});
