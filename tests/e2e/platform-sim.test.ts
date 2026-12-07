import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords } from "../../api/privacy-transport";
import type { PrivacyService } from "../../services/privacy-service";
import { currentAccessMode, setPrivacyService } from "../../services/privacy-service";
import type { GuardTimers, HookMode } from "../../utils/privacy-guard";
import { getPrivacyUsage, resetPrivacyUsage } from "../../utils/privacy-usage";
import { createHarness, type Harness } from "../helpers/harness";
import {
  installPageRecorder,
  instantiatePage,
  uninstallPageRecorder,
  type PageConfig,
  type PageInstance,
} from "../helpers/page-harness";
import { createFakePlatform, type FakePlatform } from "./platform-sim";
import { pass, resetTranscript } from "./transcript";

/** 固定步长推进的假时钟：避免原生确认计时过渡依赖真实等待。 */
function createFakeTimers(): { timers: GuardTimers; advance(ms: number): void } {
  interface FakeTask {
    handler: () => void;
    ms: number;
  }
  const tasks = new Map<number, FakeTask>();
  let seq = 0;
  const timers: GuardTimers = {
    setTimeout(handler: () => void, ms: number): number {
      seq += 1;
      tasks.set(seq, { handler, ms });
      return seq;
    },
    clearTimeout(handle: number): void {
      tasks.delete(handle);
    },
  };
  return {
    timers,
    advance(ms: number): void {
      for (const [id, task] of Array.from(tasks)) {
        task.ms -= ms;
        if (task.ms <= 0) {
          tasks.delete(id);
          task.handler();
        }
      }
    },
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

let platform: FakePlatform;
let harness: Harness;
let service: PrivacyService;
let fake: ReturnType<typeof createFakeTimers>;
let indexConfig: PageConfig;
let consentConfig: PageConfig;
let publishConfig: PageConfig;

function makeService(target: Harness, mode: HookMode): PrivacyService {
  return {
    guard: target.guard,
    mockState: target.state,
    logger: { info: () => undefined, warn: () => undefined },
    privacyMode: mode,
    decision: null,
    bootPromise: Promise.resolve(null),
  };
}

async function bootFirstLaunch(): Promise<void> {
  const decision = await harness.guard.boot(platform.wx);
  service.decision = decision;
  service.bootPromise = Promise.resolve(decision);
  expect(decision.action).toBe("consent-page");
  expect(decision.scene).toBe("first_launch");
  expect(decision.reason).toBe("need_authorization");
}

function newPage(config: PageConfig): PageInstance {
  return instantiatePage(config);
}

beforeAll(async () => {
  resetTranscript();
  const captured = installPageRecorder();
  await import("../../pages/index/index");
  indexConfig = captured[captured.length - 1];
  await import("../../pages/privacy/consent/index");
  consentConfig = captured[captured.length - 1];
  await import("../../pages/activity/publish/index");
  publishConfig = captured[captured.length - 1];
});

afterAll(() => {
  uninstallPageRecorder();
  setPrivacyService(null);
  (globalThis as unknown as { wx?: unknown }).wx = undefined;
});

beforeEach(() => {
  resetPrivacyUsage();
  clearApiCallRecords();
  fake = createFakeTimers();
  platform = createFakePlatform();
  (globalThis as unknown as { wx?: unknown }).wx = platform.wx;
  harness = createHarness({ timers: fake.timers });
  const status = harness.guard.install(platform.wx);
  service = makeService(harness, status.mode);
  setPrivacyService(service);
});

describe("平台级确定性 E2E：官方隐私事件驱动的状态迁移", () => {
  it("AC1/AC2 首启拦截 → 暂不同意 → 受限入口弹窗且不跳页 → 同意后跳转", async () => {
    await bootFirstLaunch();
    const status = harness.guard.hookStatus();
    expect(status.mode).toBe("official");
    expect(status.hooked).toEqual([]);
    expect(platform.handlers.length).toBe(1);
    pass("AC1-01", "官方事件注册=1 非法改写 wx=0 工作模式=official");
    pass("AC1-02", "启动决策=consent-page 场景=first_launch 原因=need_authorization");

    const home = newPage(indexConfig);
    await home.onLoad();
    expect(platform.relaunches).toEqual(["/pages/privacy/consent/index?scene=first_launch"]);
    expect(home.data.booting).toBe(true);
    pass("AC1-03", "首页先等启动结论并 reLaunch 授权页 首页数据未渲染");

    const consent = newPage(consentConfig);
    consent.onLoad({ scene: "first_launch" });
    await flush();
    const policy = consent.data.policy as { version: string };
    expect(policy.version).toBe("2026.12.01");
    expect((consent.data.changeSummary as string[]).length).toBe(3);
    consent.onOpenFullText();
    expect(platform.contractOpens.length).toBe(1);
    expect(platform.navigations).toContain("/pages/privacy/full/index");
    pass("AC1-04", "指引摘要版本=2026.12.01 变更摘要=3 条 打开完整指引=1 次");

    consent.onDecline();
    platform.navigations.length = 0;
    expect(platform.relaunches[1]).toBe("/pages/activity/list/index?mode=restricted");
    expect(currentAccessMode(service)).toBe("restricted");
    pass("AC2-01", "暂不同意 切换到受限列表 当前模式=restricted");

    home.refreshStatus();
    expect(home.data.mode).toBe("restricted");
    const first = home.goSignup();
    await flush();
    expect(harness.bus.getState().visible).toBe(true);
    expect(harness.bus.getState().request?.apiName).toBe("activity_signup");
    expect(platform.navigations.length).toBe(0);
    pass("AC2-02", "点活动报名 弹窗=activity_signup 跳转=0");

    home.onDialogReject();
    await first;
    expect(platform.navigations.length).toBe(0);
    expect(platform.toasts).toContain("需要同意隐私授权后使用");
    pass("AC2-03", "弹窗暂不同意 跳转=0 toast=需要同意隐私授权后使用");

    const second = home.goSignup();
    await flush();
    expect(harness.bus.getState().request?.apiName).toBe("activity_signup");
    home.onDialogAgree({ detail: { source: "native" } });
    await second;
    expect(platform.navigations).toEqual(["/pages/activity/signup/index"]);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(harness.state.consents.length).toBe(1);
    expect(harness.state.consents[0].scene).toBe("on_demand");
    pass("AC2-04", "弹窗同意 跳转=/pages/activity/signup/index 上报=1 场景=on_demand");
  });

  it("AC3 首启授权页同意：scene=first_launch 恰好上报一次", async () => {
    await bootFirstLaunch();
    const consent = newPage(consentConfig);
    consent.onLoad({ scene: "first_launch" });
    await flush();
    await consent.onAgreePrivacyAuthorization();
    expect(platform.relaunches).toEqual(["/pages/index/index"]);
    expect(harness.state.consents.length).toBe(1);
    expect(harness.state.consents[0].action).toBe("agree");
    expect(harness.state.consents[0].scene).toBe("first_launch");
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(harness.guard.getNativeResolutions().filter((item) => item.event === "agree").length).toBe(1);
    pass("AC3-01", "授权页同意 上报=1 场景=first_launch 动作=agree");
    await consent.onAgreePrivacyAuthorization();
    expect(harness.state.consents.length).toBe(1);
    pass("AC3-02", "原生回调重复触发 上报仍=1（防重复闸门生效）");
  });

  it("AC5 发布页 chooseMedia：平台先触发官方事件，同意后原生只执行一次", async () => {
    const page = newPage(publishConfig);
    page.onLoad();
    const pending = page.onTrigger();
    await flush();
    expect(platform.events.length).toBe(1);
    expect(platform.events[0].api).toBe("chooseMedia");
    expect(platform.events[0].trigger).toBe("api");
    expect(harness.bus.getState().visible).toBe(true);
    expect(platform.natives).toEqual([]);
    pass("AC5-01", "受控接口 chooseMedia 先触发官方事件 api=chooseMedia trigger=api");
    pass("AC5-02", "同意前 原生实现执行=0 授权弹窗=1");

    page.onDialogAgree({ detail: { source: "native" } });
    await pending;
    await flush();
    expect(platform.natives).toEqual(["chooseMedia"]);
    expect(page.data.result).toBe("chooseMedia 已返回 1 个临时文件");
    expect(page.data.invoked).toBe(true);
    expect(harness.guard.getNativeResolutions().filter((item) => item.event === "agree").length).toBe(1);
    pass("AC5-03", "同意后 原生执行=1 原调用返回=1 个临时文件 resolve=agree 一次");
  });

  it("AC5 拒绝路径：平台 resolve disagree，原调用 fail 且原生实现未执行", async () => {
    const page = newPage(publishConfig);
    page.onLoad();
    const pending = page.onTrigger();
    await flush();
    page.onDialogReject();
    await pending;
    await flush();
    expect(platform.natives).toEqual([]);
    expect(platform.resolutions.length).toBe(1);
    expect(platform.resolutions[0].event).toBe("disagree");
    expect(page.data.nativeResult).toBe("fail");
    expect(String(page.data.result)).toContain("privacy authorization denied");
    expect(harness.bus.getState().visible).toBe(false);
    pass("AC5-04", "暂不同意 resolve=disagree 原生执行=0 原调用=fail 弹窗关闭");
  });

  it("AC5 官方事件只挂起不自动结算，页面卸载放弃挂起且不伪造用户选择", async () => {
    const page = newPage(publishConfig);
    page.onLoad();
    const pending = page.onTrigger();
    await flush();
    // 弹窗是模态的：时钟推进 10 秒也不替用户做选择。
    fake.advance(10000);
    await flush();
    expect(platform.resolutions).toEqual([]);
    expect(harness.bus.getState().visible).toBe(true);
    expect(platform.natives).toEqual([]);
    pass("AC5-05", "事件到达后推进 10s 不自动结算 resolve=0 弹窗仍在");

    let settled = false;
    void pending.then(
      () => { settled = true; },
      () => { settled = true; }
    );
    page.onUnload();
    await flush();
    // 卸载只解除引用：不 resolve(disagree)、不 resolve(agree)，原调用保持未结算。
    expect(settled).toBe(false);
    expect(platform.resolutions).toEqual([]);
    expect(platform.natives).toEqual([]);
    expect(harness.bus.getState().visible).toBe(false);
    expect(harness.guard.hasPendingNativeResolve()).toBe(false);
    expect(page.data.nativeResult).toBe("");
    pass("AC5-06", "页面卸载放弃挂起 resolve=0 不伪造选择 原生执行=0");
  });

  it("AC5 同一接口重复触发：只弹一次窗，同意后全部放行一次", async () => {
    let shows = 0;
    const unsubscribe = harness.bus.subscribe((state) => {
      if (state.visible) shows += 1;
    });
    let successCount = 0;
    platform.wx.chooseMedia({ success: () => { successCount += 1; } });
    platform.wx.chooseMedia({ success: () => { successCount += 1; } });
    expect(platform.events.length).toBe(2);
    expect(platform.handlers.length).toBe(1);
    expect(shows).toBe(1);
    pass("AC5-07", "同一轮重复触发=2 次 授权弹窗=1 次");
    await harness.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "native");
    expect(successCount).toBe(2);
    expect(platform.natives.length).toBe(2);
    expect(harness.guard.getNativeResolutions().filter((item) => item.event === "agree").length).toBe(1);
    pass("AC5-08", "同意 resolve=1 次 两次原调用均放行 原生执行=2");
    unsubscribe();
  });
});
