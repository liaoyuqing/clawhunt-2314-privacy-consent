import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords } from "../api/privacy-transport";
import { createHarness, type Harness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { installPageRecorder, instantiatePage, type PageConfig, type PageInstance } from "./helpers/page-harness";
import { writeStoredConsent } from "../utils/consent-store";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";
import type { StartupDecision } from "../utils/privacy-types";
import type { PrivacyService } from "../services/privacy-service";

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/**
 * 首页安全断言：启动结论出来前不渲染首页；未同意时首页只能渲染公开内容，
 * 整个生命周期不调用任何隐私接口；已同意时同一入口恢复 normal 且不弹窗。
 */
describe("首页在同意前被挡住、且不触碰任何隐私接口", () => {
  let wxMock: WxMock;
  let h: Harness;
  let service: PrivacyService;
  let setPrivacyService: (s: PrivacyService | null) => void;
  let homeConfig: PageConfig;

  beforeAll(async () => {
    const captured = installPageRecorder();
    await import("../pages/index/index");
    setPrivacyService = (await import("../services/privacy-service")).setPrivacyService;
    homeConfig = captured[0];
  });

  beforeEach(() => {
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
    uninstallWxMock();
  });

  function newHome(): PageInstance {
    return instantiatePage(homeConfig);
  }

  it("启动结论返回前首页不渲染；未同意时落到受限首页，公开内容照常加载", async () => {
    const boot = deferred<StartupDecision | null>();
    service.bootPromise = boot.promise;

    const home = newHome();
    const loading = home.onLoad();
    await Promise.resolve();

    // 启动拦截结论未出：booting 仍为 true，首页内容不渲染，但公开内容已独立加载。
    expect(home.data.booting).toBe(true);
    expect(home.data.mode).toBe("normal");
    expect((home.data.publicActivities as unknown[]).length).toBe(3);

    boot.resolve(null);
    await loading;
    expect(home.data.booting).toBe(false);
    expect(home.data.mode).toBe("restricted");

    // 走完 onShow 生命周期，依然没有任何跳转与隐私接口调用。
    home.onShow();
    await Promise.resolve();
    expect(wxMock.navigations).toEqual([]);
    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(getPrivacyUsage().guardedCalls).toBe(0);
    expect(getPrivacyUsage().consentPosts).toBe(0);
    expect((home.data.publicActivities as unknown[]).length).toBe(3);
  });

  it("已同意时同一入口为 normal、不弹窗，公开内容同样加载", async () => {
    writeStoredConsent(h.store, {
      consented: true,
      consentVersion: "2026.12.01",
      scene: "first_launch",
      agreedAt: "2026-12-07T00:00:00.000Z",
    });

    const home = newHome();
    await home.onLoad();

    expect(home.data.booting).toBe(false);
    expect(home.data.mode).toBe("normal");
    expect(h.bus.getState().visible).toBe(false);
    expect(wxMock.navigations).toEqual([]);
    expect(wxMock.privacyApiCalls).toEqual([]);
    expect((home.data.publicActivities as unknown[]).length).toBe(3);
  });
});