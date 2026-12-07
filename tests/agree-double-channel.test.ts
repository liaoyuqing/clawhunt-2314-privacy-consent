import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords } from "../api/privacy-transport";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";
import { dialogOpenType } from "../utils/privacy-types";
import { createHarness, type Harness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import {
  installPageRecorder,
  instantiatePage,
  type PageConfig,
  type PageInstance,
} from "./helpers/page-harness";
import type { PrivacyService } from "../services/privacy-service";

/** 让出若干轮微任务 + 一个宏任务，等 onLoad 里的异步探测落定。 */
async function settle(times = 2): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

function probeReturning(value: boolean | "fail" | "throw") {
  return {
    getPrivacySetting(opts: { success: (res: { needAuthorization: boolean; needPrivacyAuthorization: boolean }) => void; fail?: (err: unknown) => void }) {
      if (value === "throw") throw new Error("getPrivacySetting unavailable");
      if (value === "fail") {
        if (opts.fail) opts.fail({ errMsg: "getPrivacySetting:fail" });
        return;
      }
      opts.success({ needAuthorization: value, needPrivacyAuthorization: value });
    },
  };
}

describe("同意按钮双通道：open-type 前置判定 + completeAgree 幂等", () => {
  let wxMock: WxMock;
  let h: Harness;
  let setPrivacyService: (s: PrivacyService | null) => void;
  let consentConfig: PageConfig;

  beforeAll(async () => {
    const captured = installPageRecorder();
    await import("../pages/privacy/consent/index");
    setPrivacyService = (await import("../services/privacy-service")).setPrivacyService;
    consentConfig = captured[0];
  });

  beforeEach(() => {
    clearApiCallRecords();
    resetPrivacyUsage();
  });

  afterEach(() => {
    uninstallWxMock();
    setPrivacyService(null);
  });

  function boot(options: { needAuthorization: boolean; nativeAgreeSupported?: boolean }): void {
    wxMock = installWxMock({
      hasOfficialEvent: true,
      nativeAgreeSupported: options.nativeAgreeSupported !== false,
      needAuthorization: options.needAuthorization,
    });
    h = createHarness();
    h.guard.install(wxMock.surface);
    setPrivacyService({
      guard: h.guard,
      mockState: h.state,
      logger: { info: () => undefined, warn: () => undefined },
      privacyMode: "official",
      decision: null,
      bootPromise: Promise.resolve(null),
    });
  }

  async function newConsentPage(): Promise<PageInstance> {
    const page = instantiatePage(consentConfig);
    page.onLoad({});
    await settle();
    return page;
  }

  it("dialogOpenType 只在「能力可用 && needAuthorization=true」时返回原生 open-type", async () => {
    expect(await dialogOpenType(false, probeReturning(true))).toBe("");
    expect(await dialogOpenType(true, probeReturning(false))).toBe("");
    expect(await dialogOpenType(true, probeReturning(true))).toBe("agreePrivacyAuthorization");
    expect(await dialogOpenType(true, probeReturning("fail"))).toBe("");
    expect(await dialogOpenType(true, probeReturning("throw"))).toBe("");
  });

  it("不需要原生授权时只点按钮（模拟原生回调不来）：JS 路径完成同意并上报一次", async () => {
    boot({ needAuthorization: false });
    const page = await newConsentPage();
    expect(page.data.openType).toBe("");

    await page.onAgreeTap();

    expect(page.data.settled).toBe(true);
    expect(page.data.awaitingNative).toBe(false);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(wxMock.relaunches).toEqual(["/pages/index/index"]);
  });

  it("需要原生授权时只收到原生回调：只结算一次，重复回调不再上报", async () => {
    boot({ needAuthorization: true });
    const page = await newConsentPage();
    expect(page.data.openType).toBe("agreePrivacyAuthorization");

    await page.onAgreePrivacyAuthorization();
    await page.onAgreePrivacyAuthorization();

    expect(page.data.settled).toBe(true);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(wxMock.relaunches).toEqual(["/pages/index/index"]);
  });

  it("tap 与原生回调同时到达：只结算一次、只上报一次", async () => {
    boot({ needAuthorization: true });
    const page = await newConsentPage();
    expect(page.data.openType).toBe("agreePrivacyAuthorization");

    const tapped = page.onAgreeTap();
    const native = page.onAgreePrivacyAuthorization();
    await Promise.all([tapped, native]);
    await settle(1);

    expect(page.data.settled).toBe(true);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(wxMock.relaunches).toHaveLength(1);
  });
});
