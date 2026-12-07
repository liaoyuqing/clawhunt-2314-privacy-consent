import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { privacyDialogBus } from "../utils/privacy-dialog-bus";
import { resetPrivacyUsage } from "../utils/privacy-usage";
import { setPrivacyService, type PrivacyService } from "../services/privacy-service";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type ControlledApiOptions, type WxMock } from "./helpers/wx-mock";
import {
  installPageRecorder,
  instantiatePage,
  uninstallPageRecorder,
  type PageConfig,
  type PageInstance,
} from "./helpers/page-harness";

/**
 * AC5 调用点包装：official 模式（环境提供官方事件）但平台从不派发事件。
 * 发布页必须走 guardedChooseMedia，先弹窗、同意后才调用 wx.chooseMedia；
 * 若绕过包装直接调原生，本文件的 0 次断言会立即失败。
 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

let wxMock: WxMock;
let publishConfig: PageConfig;
let harness: ReturnType<typeof createHarness>;

function pageService(): PrivacyService {
  return {
    guard: harness.guard,
    mockState: harness.state,
    logger: { info: () => undefined, warn: () => undefined },
    privacyMode: "official",
    decision: null,
    bootPromise: Promise.resolve(null),
  };
}

function newPublishPage(): PageInstance {
  const page = instantiatePage(publishConfig);
  page.onLoad();
  return page;
}

function captureChooseMedia(): ControlledApiOptions[] {
  const calls: ControlledApiOptions[] = [];
  wxMock.setNativeImplementation("chooseMedia", (opts?: ControlledApiOptions) => {
    calls.push(opts || {});
    if (opts && opts.success) {
      opts.success({ tempFiles: [{ tempFilePath: "mock://media-0001.png" }] });
    }
  });
  return calls;
}

beforeAll(async () => {
  const pages = installPageRecorder();
  await import("../pages/activity/publish/index");
  publishConfig = pages[pages.length - 1];
});

afterAll(() => {
  uninstallPageRecorder();
});

beforeEach(() => {
  privacyDialogBus.hide();
  resetPrivacyUsage();
  // 官方事件能力存在（official 模式），但 wx.chooseMedia 的 mock 从不回调 handlers。
  wxMock = installWxMock({ hasOfficialEvent: true, nativeAgreeSupported: true, needAuthorization: true });
  harness = createHarness();
  harness.guard.install(wxMock.surface);
  setPrivacyService(pageService());
});

afterEach(() => {
  uninstallWxMock();
  setPrivacyService(null);
  privacyDialogBus.hide();
});

describe("guardedChooseMedia：调用点拦截，不依赖平台派发官方事件", () => {
  it("官方事件从不触发时，点发布先弹窗且 wx.chooseMedia 0 次；同意后恰 1 次且参数原样透传", async () => {
    const calls = captureChooseMedia();
    const page = newPublishPage();

    const pending = page.onTrigger();
    await flush();

    expect(wxMock.onNeedPrivacyAuthorizationCalls).toBe(1);
    expect(harness.bus.getState().visible).toBe(true);
    expect(harness.bus.getState().request?.apiName).toBe("chooseMedia");
    expect(calls).toHaveLength(0);
    expect(page.data.invoked).toBe(false);
    expect(page.data.nativeResult).toBe("");

    page.onDialogAgree({ detail: { source: "native" } });
    await pending;
    await flush();

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ count: 1, mediaType: ["image"], sourceType: ["album"] });
    expect(page.data.result).toBe("chooseMedia 已返回 1 个临时文件");
    expect(page.data.invoked).toBe(true);
    expect(page.data.nativeResult).toBe("success");
  });

  it("点暂不同意时 wx.chooseMedia 0 次，页面明确显示未调用原生接口", async () => {
    const calls = captureChooseMedia();
    const page = newPublishPage();

    const pending = page.onTrigger();
    await flush();
    page.onDialogReject();
    await pending;
    await flush();

    expect(calls).toHaveLength(0);
    expect(page.data.invoked).toBe(false);
    expect(page.data.nativeResult).toBe("not-called");
    expect(String(page.data.result)).toContain("未同意隐私授权");
  });
});
