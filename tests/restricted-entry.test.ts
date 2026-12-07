import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearApiCallRecords } from "../api/privacy-transport";
import { createHarness, type Harness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { installPageRecorder, instantiatePage, type PageConfig, type PageInstance } from "./helpers/page-harness";
import { writeStoredConsent } from "../utils/consent-store";
import { entryApiName, requiresConsentPaths } from "../utils/restricted-routes";
import type { PrivacyService } from "../services/privacy-service";

describe("受限模式入口拦截与手机号失败提示", () => {
  let wxMock: WxMock;
  let h: Harness;
  let service: PrivacyService;
  let setPrivacyService: (s: PrivacyService | null) => void;
  let homeConfig: PageConfig;
  let signupConfig: PageConfig;

  beforeAll(async () => {
    // Page(...) 在页面模块求值时调用，所以必须先装记录器再动态 import。
    const captured = installPageRecorder();
    await import("../pages/index/index");
    await import("../pages/activity/signup/index");
    setPrivacyService = (await import("../services/privacy-service")).setPrivacyService;
    homeConfig = captured[0];
    signupConfig = captured[1];
  });

  beforeEach(() => {
    clearApiCallRecords();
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
    vi.useRealTimers();
    uninstallWxMock();
  });

  function newHome(): PageInstance {
    return instantiatePage(homeConfig);
  }

  function markConsented(): void {
    writeStoredConsent(h.store, {
      consented: true,
      consentVersion: "2026.12.01",
      scene: "first_launch",
      agreedAt: "2026-12-07T00:00:00.000Z",
    });
  }

  it("未同意时点「活动报名」：弹出授权弹窗且不跳转", async () => {
    const home = newHome();
    home.refreshStatus();

    expect(home.data.mode).toBe("restricted");
    const pending = home.goSignup();
    await Promise.resolve();

    expect(h.bus.getState().visible).toBe(true);
    expect(h.bus.getState().request?.apiName).toBe("activity_signup");
    expect(wxMock.navigations).toHaveLength(0);

    h.guard.onDialogReject("reject-privacy-authorization");
    await pending;
    expect(wxMock.navigations).toHaveLength(0);
    expect(wxMock.toasts.map((t) => t.title)).toContain("需要同意隐私授权后使用");
  });

  it("四个需授权入口逐个拦截：都弹窗、都不跳转、apiName 各自对应", async () => {
    const cases: Array<[keyof PageInstance, string]> = [
      ["goSignup", "pages/activity/signup/index"],
      ["goPublish", "pages/activity/publish/index"],
      ["goScan", "pages/scan/index"],
      ["goProfile", "pages/profile/index"],
    ];
    expect(requiresConsentPaths().sort()).toEqual(cases.map(([, p]) => p).sort());

    for (const [method, path] of cases) {
      const home = newHome();
      const pending = (home[method] as () => Promise<void>)();
      await Promise.resolve();

      expect(h.bus.getState().visible).toBe(true);
      expect(h.bus.getState().request?.apiName).toBe(entryApiName(path));
      expect(wxMock.navigations).toHaveLength(0);

      h.guard.onDialogReject("reject-privacy-authorization");
      await pending;
      expect(wxMock.navigations).toHaveLength(0);
    }
  });

  it("已同意后四个入口正常放行，不再弹窗", async () => {
    markConsented();
    const cases: Array<[string, string]> = [
      ["goSignup", "/pages/activity/signup/index"],
      ["goPublish", "/pages/activity/publish/index"],
      ["goScan", "/pages/scan/index"],
      ["goProfile", "/pages/profile/index"],
    ];

    for (const [method, url] of cases) {
      const home = newHome();
      home.refreshStatus();
      expect(home.data.mode).toBe("normal");
      await (home[method] as () => Promise<void>)();
      expect(h.bus.getState().visible).toBe(false);
      expect(wxMock.navigations).toContain(url);
    }
  });

  it("getPhoneNumber 返回 fail 时页面显示失败态并 toast，不再静默", async () => {
    const signup = instantiatePage(signupConfig);
    await signup.onGetPhoneNumber({ detail: { errMsg: "getPhoneNumber:fail no permission" } });

    expect(signup.data.failed).toBe(true);
    expect(String(signup.data.result).startsWith("失败：")).toBe(true);
    expect(String(signup.data.result)).toContain("getPhoneNumber:fail no permission");
    expect(wxMock.toasts.map((t) => t.title)).toContain("获取手机号失败，请稍后重试");
  });

  it("getPhoneNumber 未返回凭证时同样落成失败态", async () => {
    const signup = instantiatePage(signupConfig);
    await signup.onGetPhoneNumber({ detail: {} });

    expect(signup.data.failed).toBe(true);
    expect(String(signup.data.result)).toContain("未返回手机号凭证");
  });

  it("点击后原生回调始终不来时，兜底计时器给出可见失败提示", async () => {
    vi.useFakeTimers();
    const signup = instantiatePage(signupConfig);
    signup.onPhoneButtonTap();
    vi.advanceTimersByTime(1500);

    expect(signup.data.failed).toBe(true);
    expect(String(signup.data.result)).toContain("未收到手机号回调");
    expect(wxMock.toasts.map((t) => t.title)).toContain("获取手机号失败，请稍后重试");
  });
});
