import * as fs from "fs";
import * as path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords, countApiCalls, PRIVACY_API } from "../../api/privacy-transport";
import {
  bootPrivacyService,
  createPrivacyService,
  currentAccessMode,
  setPrivacyService,
} from "../../services/privacy-service";
import type { PrivacyService } from "../../services/privacy-service";
import { privacyDialogBus } from "../../utils/privacy-dialog-bus";
import { CONSENT_STORAGE_KEY } from "../../utils/consent-store";
import { getPublicActivities, getPublicFaqs, loadPublicActivities } from "../../utils/public-content";
import { getPrivacyUsage, resetPrivacyUsage } from "../../utils/privacy-usage";
import {
  instantiatePage,
  installPageRecorder,
  uninstallPageRecorder,
  type PageConfig,
  type PageInstance,
} from "../helpers/page-harness";
import { createFakePlatform, type FakePlatform } from "./platform-sim";
import { pass, resetTranscript } from "./transcript";

/**
 * 平台级确定性 E2E：只替换 wx 全局，其余全部加载仓库里的真实业务代码。
 *
 * - 假平台 `platform-sim.ts` 只提供平台能力：wx 全局、官方隐私事件通道、
 *   受控接口的原生实现与「等待 resolve」语义、本地存储、导航与 toast；
 * - 用例 import 真实的 `pages/*`、`components/*`、`services/privacy-service.ts`、
 *   `utils/privacy-guard.ts`，并驱动它们真实的生命周期方法；
 * - 断言取真实页面的 data、真实的 `wx.navigateTo` / `wx.reLaunch` 调用、
 *   真实的 mock 传输层同意记录，不在测试里重写业务逻辑或用另一套期望值。
 */
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCENARIO_KEY = "clawhunt_privacy_scenario";

interface ComponentConfig {
  data?: Record<string, unknown>;
  methods?: Record<string, unknown>;
  [key: string]: unknown;
}

let platform: FakePlatform;
let service: PrivacyService;
let indexConfig: PageConfig;
let consentConfig: PageConfig;
let listConfig: PageConfig;
let faqConfig: PageConfig;
let publishConfig: PageConfig;
let dialogConfig: ComponentConfig;

/** 捕获真实 Component({...}) 注册（隐私弹窗组件）。 */
function installComponentRecorder(): ComponentConfig[] {
  const captured: ComponentConfig[] = [];
  const g = globalThis as unknown as Record<string, unknown>;
  g.Component = (config: ComponentConfig) => {
    captured.push(config);
  };
  return captured;
}

function uninstallComponentRecorder(): void {
  delete (globalThis as unknown as Record<string, unknown>).Component;
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** 每个用例一套全新的假平台：清空真实总线、计数器、接口记录与本地存储。 */
function freshPlatform(): FakePlatform {
  privacyDialogBus.hide();
  resetPrivacyUsage();
  clearApiCallRecords();
  platform = createFakePlatform();
  (globalThis as unknown as { wx?: unknown }).wx = platform.wx;
  return platform;
}

/** 用真实 services/privacy-service.ts 装配并按真实 app.ts 的启动顺序执行启动拦截。 */
async function bootApp(scenario?: "first_launch" | "need_reconsent" | "granted"): Promise<PrivacyService> {
  if (scenario) platform.wx.setStorageSync(SCENARIO_KEY, scenario);
  // 启动只读本地同意记录：need_reconsent 场景必须写入旧版本同意，不能依赖服务端状态。
  if (scenario === "need_reconsent") {
    platform.wx.setStorageSync(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ consented: true, consentVersion: "2026.11.01", scene: "first_launch", agreedAt: "2026-11-01T00:00:00Z" }),
    );
  }
  const created = createPrivacyService();
  setPrivacyService(created);
  service = created;
  await bootPrivacyService(created);
  return created;
}

function newPage(config: PageConfig): PageInstance {
  return instantiatePage(config);
}

beforeAll(async () => {
  resetTranscript();
  const pages = installPageRecorder();
  const components = installComponentRecorder();
  await import("../../pages/index/index");
  indexConfig = pages[pages.length - 1];
  await import("../../pages/privacy/consent/index");
  consentConfig = pages[pages.length - 1];
  await import("../../pages/activity/list/index");
  listConfig = pages[pages.length - 1];
  await import("../../pages/faq/index");
  faqConfig = pages[pages.length - 1];
  await import("../../pages/activity/publish/index");
  publishConfig = pages[pages.length - 1];
  await import("../../components/privacy-dialog/privacy-dialog");
  dialogConfig = components[components.length - 1];
});

afterAll(() => {
  uninstallPageRecorder();
  uninstallComponentRecorder();
  setPrivacyService(null);
  (globalThis as unknown as { wx?: unknown }).wx = undefined;
});

beforeEach(() => {
  freshPlatform();
});

describe("真实页面与真实服务在假平台上的确定性 E2E", () => {
  it("AC1/AC2 首启拦截 → 暂不同意 → 受限四入口逐个拦截 → 公开入口直通 → 同意后跳真实路由", async () => {
    const booted = await bootApp();
    expect(booted.privacyMode).toBe("official");
    expect(booted.guard.hookStatus().hooked).toEqual([]);
    expect(booted.guard.hookStatus().total).toBe(0);
    expect(platform.handlers.length).toBe(1);
    expect(booted.decision).toEqual({ action: "consent-page", scene: "first_launch", reason: "need_authorization" });
    pass("AC1-01", "真实 privacy-service 装配 工作模式=official 官方事件注册=1 wx 改写=0");
    pass("AC1-02", "真实启动拦截 决策=consent-page 场景=first_launch 原因=need_authorization");

    const home = newPage(indexConfig);
    await home.onLoad();
    expect(platform.relaunches).toEqual(["/pages/privacy/consent/index?scene=first_launch"]);
    expect(home.data.booting).toBe(true);
    home.onShow();
    expect(home.data.booting).toBe(true);
    expect(home.data.mode).toBe("restricted");
    expect(home.data.privacyStatus).toBe("未授权（受限模式）");
    pass("AC1-03", "真实首页 onLoad 先 reLaunch 授权页 onShow 现读守卫=restricted 且 booting 仍为 true");

    const consent = newPage(consentConfig);
    consent.onLoad({ scene: "first_launch" });
    await flush();
    // 结构性保证：授权页只读打包快照，同意前没有任何 wx.request。
    expect(platform.requests).toEqual([]);
    if (typeof consent.onShow === "function") consent.onShow();
    const policy = consent.data.policy as { version: string };
    expect(consent.data.scene).toBe("first_launch");
    expect(consent.data.versionUpdate).toBe(false);
    expect(policy.version).toBe("2026.12.01");
    expect((consent.data.changeSummary as string[]).length).toBe(3);
    expect(consent.data.openType).toBe("agreePrivacyAuthorization");
    consent.onOpenFullText();
    expect(platform.contractOpens.length).toBe(1);
    expect(platform.navigations).toContain("/pages/privacy/full/index");
    pass("AC1-04", "真实授权页 data：指引=2026.12.01 变更摘要=3 条 open-type=agreePrivacyAuthorization 完整指引=1 次");
    pass("AC1-05", "真实授权页同意前 wx.request=0 指引摘要来自打包快照 2026.12.01 变更摘要=3 条");

    consent.onDecline();
    expect(platform.relaunches).toEqual([
      "/pages/privacy/consent/index?scene=first_launch",
      "/pages/activity/list/index?mode=restricted",
    ]);
    expect(currentAccessMode(service)).toBe("restricted");
    pass("AC2-01", "真实授权页暂不同意 切换到受限列表 当前模式=restricted");

    home.refreshStatus();
    expect(home.data.mode).toBe("restricted");
    platform.navigations.length = 0;
    home.goActivityList();
    home.goFaq();
    expect(platform.navigations).toEqual(["/pages/activity/list/index", "/pages/faq/index"]);
    expect(privacyDialogBus.getState().visible).toBe(false);
    platform.navigations.length = 0;
    pass("AC2-02", "受限模式公开入口 goActivityList/goFaq 直接跳真实路由且不弹窗");

    const gated: Array<{ method: string; apiName: string }> = [
      { method: "goSignup", apiName: "activity_signup" },
      { method: "goPublish", apiName: "activity_publish" },
      { method: "goScan", apiName: "scan_checkin" },
      { method: "goProfile", apiName: "profile_center" },
    ];
    for (const entry of gated) {
      const pending = home[entry.method]();
      expect(privacyDialogBus.getState().visible).toBe(true);
      expect(privacyDialogBus.getState().request?.apiName).toBe(entry.apiName);
      expect(platform.navigations).toEqual([]);
      home.onDialogReject();
      await pending;
      expect(platform.navigations).toEqual([]);
    }
    expect(platform.toasts.filter((title) => title === "需要同意隐私授权后使用").length).toBe(gated.length);
    pass("AC2-03", "受限模式四个需授权入口逐个弹窗(activity_signup/activity_publish/scan_checkin/profile_center) 跳转=0");
    // 从启动、受限浏览到四次入口弹窗，平台侧 wx.request 始终为 0。
    expect(platform.requests).toEqual([]);
    pass("AC2-03B", "受限流程至同意前 平台 wx.request=0（启动/浏览/四次弹窗均未发请求）");

    const agreed = home.goPublish();
    expect(privacyDialogBus.getState().request?.apiName).toBe("activity_publish");
    home.onDialogAgree({ detail: { source: "native" } });
    await agreed;
    expect(platform.navigations).toEqual(["/pages/activity/publish/index"]);
    expect(service.mockState.consents).toHaveLength(1);
    expect(service.mockState.consents[0].action).toBe("agree");
    expect(service.mockState.consents[0].scene).toBe("on_demand");
    expect(countApiCalls(PRIVACY_API.consents)).toBe(1);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    pass("AC2-04", "真实弹窗同意 跳转=/pages/activity/publish/index 上报=1 场景=on_demand 动作=agree");

    platform.navigations.length = 0;
    home.goSignup();
    home.goScan();
    home.goProfile();
    await flush();
    expect(platform.navigations).toEqual([
      "/pages/activity/signup/index",
      "/pages/scan/index",
      "/pages/profile/index",
    ]);
    expect(privacyDialogBus.getState().visible).toBe(false);
    expect(home.data.mode).toBe("normal");
    pass("AC2-05", "同意后其余需授权入口直接跳真实路由(报名/扫码/我的) 不再弹窗");
  });

  it("AC3 真实授权页原生回调同意：first_launch 恰上报一次，重复回调不重复上报", async () => {
    await bootApp();
    const consent = newPage(consentConfig);
    consent.onLoad({ scene: "first_launch" });
    await flush();
    await consent.onAgreePrivacyAuthorization();
    expect(platform.relaunches).toEqual(["/pages/index/index"]);
    expect(consent.data.agreed).toBe(true);
    expect(consent.data.settled).toBe(true);
    expect(service.mockState.consents).toHaveLength(1);
    expect(service.mockState.consents[0]).toMatchObject({ action: "agree", scene: "first_launch" });
    expect(countApiCalls(PRIVACY_API.consents)).toBe(1);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    pass("AC3-01", "真实授权页原生回调同意 上报=1 场景=first_launch 动作=agree 回首页");

    await consent.onAgreePrivacyAuthorization();
    expect(service.mockState.consents).toHaveLength(1);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    pass("AC3-02", "原生回调重复触发 上报仍=1（页面 settled 与守卫闸门双重生效）");
  });

  it("AC3/AC4 真实 privacy-service：first_launch 与 version_update 两场景互斥且各恰一次", async () => {
    freshPlatform();
    await bootApp();
    const consent1 = newPage(consentConfig);
    consent1.onLoad({ scene: "first_launch" });
    await flush();
    await consent1.onAgreePrivacyAuthorization();
    const firstScenes = service.mockState.consents.map((record) => record.scene);
    expect(firstScenes).toEqual(["first_launch"]);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(countApiCalls(PRIVACY_API.consents)).toBe(1);

    freshPlatform();
    await bootApp("need_reconsent");
    expect(service.decision).toEqual({ action: "consent-page", scene: "version_update", reason: "need_reconsent" });
    const consent2 = newPage(consentConfig);
    consent2.onLoad({ scene: "version_update" });
    await flush();
    expect(consent2.data.versionUpdate).toBe(true);
    expect(consent2.data.scene).toBe("version_update");
    await consent2.onAgreePrivacyAuthorization();
    const secondScenes = service.mockState.consents.map((record) => record.scene);
    expect(secondScenes).toEqual(["version_update"]);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(countApiCalls(PRIVACY_API.consents)).toBe(1);
    pass("AC4-01", "真实 privacy-service 版本更新场景 上报=1 场景=version_update 页面 versionUpdate=true");

    expect(firstScenes).not.toEqual(secondScenes);
    expect(firstScenes.filter((scene) => scene === "version_update")).toEqual([]);
    expect(secondScenes.filter((scene) => scene === "first_launch")).toEqual([]);
    pass("AC4-02", "两场景互斥 first_launch 只报 first_launch、version_update 只报 version_update 各恰 1 次");
  });

  it("AC5 真实 publish 页 + 真实守卫：调用点先拦截、同意后放行、页面卸载不伪造选择", async () => {
    await bootApp();
    const page = newPage(publishConfig);
    page.onLoad();
    const pending = page.onTrigger();
    await flush();
    // 官方事件能力存在但平台一次也没派发：拦截完全由调用点包装保证。
    expect(platform.events).toHaveLength(0);
    expect(platform.resolutions).toHaveLength(0);
    expect(platform.natives).toEqual([]);
    expect(page.data.invoked).toBe(false);
    expect(page.data.nativeResult).toBe("");
    expect(privacyDialogBus.getState().visible).toBe(true);
    pass("AC5-01", "调用点包装 chooseMedia 先弹授权窗 平台官方事件=0 原生实现=0");
    pass("AC5-02", "同意前 原生实现执行=0 原调用未返回 授权弹窗=1");

    page.onDialogAgree({ detail: { source: "native" } });
    await pending;
    await flush();
    expect(platform.natives).toEqual(["chooseMedia"]);
    expect(platform.events).toHaveLength(1);
    expect(platform.resolutions).toEqual([{ event: "agree", buttonId: "agree-privacy-authorization" }]);
    expect(page.data.result).toBe("chooseMedia 已返回 1 个临时文件");
    expect(page.data.invoked).toBe(true);
    expect(page.data.resolved).toBe(true);
    pass("AC5-03", "同意后 原生执行=1 原调用返回=1 个临时文件 官方事件 resolve=agree");

    freshPlatform();
    await bootApp();
    const unloadPage = newPage(publishConfig);
    unloadPage.onLoad();
    const hanging = unloadPage.onTrigger();
    await flush();
    expect(platform.events).toHaveLength(0);
    expect(platform.resolutions).toEqual([]);
    expect(unloadPage.data.invoked).toBe(false);

    unloadPage.onUnload();
    await hanging;
    await flush();
    expect(platform.events).toHaveLength(0);
    expect(platform.resolutions).toEqual([]);
    expect(platform.natives).toEqual([]);
    expect(unloadPage.data.nativeResult).toBe("not-called");
    expect(unloadPage.data.invoked).toBe(false);
    expect(String(unloadPage.data.result)).toContain("未同意隐私授权");
    expect(service.guard.getNativeResolutions()).toEqual([]);
    expect(getPrivacyUsage().consentPosts).toBe(0);
    pass("AC5-04", "页面卸载放弃挂起 官方 resolve=0 原生执行=0 原调用明确未触达原生");
  });

  it("AC2 受限模式公开内容：真实页面与公开数据源提供 3 活动 + 3 FAQ，隐私接口/官方事件/原生执行全为 0", async () => {
    await bootApp();
    const consent = newPage(consentConfig);
    consent.onLoad({ scene: "first_launch" });
    await flush();
    consent.onDecline();
    expect(currentAccessMode(service)).toBe("restricted");

    // 从这一刻起只观察「受限模式浏览公开内容」本身是否触达隐私接口。
    clearApiCallRecords();

    const activities = await loadPublicActivities();
    expect(activities).toHaveLength(3);
    expect(getPublicFaqs()).toHaveLength(3);
    expect(activities).toEqual(getPublicActivities());

    const list = newPage(listConfig);
    const faq = newPage(faqConfig);
    expect((list.data.activities as unknown[]).length).toBe(3);
    expect((faq.data.faqs as unknown[]).length).toBe(3);

    expect(getPrivacyUsage().consentPosts).toBe(0);
    expect(countApiCalls(PRIVACY_API.policyCurrent)).toBe(0);
    expect(countApiCalls(PRIVACY_API.consentStatus)).toBe(0);
    expect(countApiCalls(PRIVACY_API.consents)).toBe(0);
    expect(platform.events).toHaveLength(0);
    expect(platform.natives).toHaveLength(0);
    pass("AC2-06", "受限模式公开内容 活动=3 FAQ=3 隐私接口=0 官方事件=0 原生执行=0");
  });

  it("E2E 视图绑定：真实 WXML 的事件处理函数与数据引用都能在真实页面/组件配置里找到", () => {
    const views: Array<{ name: string; wxml: string; handlers: Record<string, unknown>; data: Record<string, unknown> }> = [
      { name: "pages/index/index", wxml: readWxml("pages/index/index.wxml"), handlers: indexConfig, data: pageData(indexConfig) },
      { name: "pages/privacy/consent/index", wxml: readWxml("pages/privacy/consent/index.wxml"), handlers: consentConfig, data: pageData(consentConfig) },
      { name: "pages/activity/publish/index", wxml: readWxml("pages/activity/publish/index.wxml"), handlers: publishConfig, data: pageData(publishConfig) },
      { name: "components/privacy-dialog", wxml: readWxml("components/privacy-dialog/privacy-dialog.wxml"), handlers: dialogConfig.methods || {}, data: pageData(dialogConfig) },
    ];
    let handlerCount = 0;
    let dataCount = 0;
    for (const view of views) {
      const handlers = eventHandlers(view.wxml);
      expect(handlers.length).toBeGreaterThan(0);
      for (const handler of handlers) {
        expect(typeof view.handlers[handler], view.name + " 的 " + handler).toBe("function");
        handlerCount += 1;
      }
      const keys = dataReferences(view.wxml);
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        expect(Object.prototype.hasOwnProperty.call(view.data, key), view.name + " 的 data." + key).toBe(true);
        dataCount += 1;
      }
    }
    pass("E2E-01", "真实 WXML 事件绑定 " + handlerCount + " 处全部命中页面/组件真实方法");
    pass("E2E-02", "真实 WXML 数据引用 " + dataCount + " 处全部命中页面/组件真实 data 字段");
  });
});

function readWxml(relative: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relative), "utf8");
}

function pageData(config: PageConfig | ComponentConfig): Record<string, unknown> {
  return (config.data || {}) as Record<string, unknown>;
}

/** WXML 里 bindtap / bind:agree / bindagreeprivacyauthorization 等事件绑定的处理函数名。 */
function eventHandlers(wxml: string): string[] {
  const names = new Set<string>();
  const pattern = /\b(?:bind|catch)(?::)?[a-zA-Z][\w-]*\s*=\s*"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(wxml)) !== null) names.add(match[1].trim());
  return [...names].sort();
}

const WXML_KEYWORDS = new Set(["true", "false", "null", "undefined", "length", "item", "index"]);

/** WXML mustache 里引用到的顶层数据字段（去掉表达式里的字符串字面量、关键字与循环变量）。 */
function dataReferences(wxml: string): string[] {
  const keys = new Set<string>();
  const mustache = /{{([^}]*)}}/g;
  let match: RegExpExecArray | null;
  while ((match = mustache.exec(wxml)) !== null) {
    const expression = match[1].replace(/'[^']*'|"[^"]*"/g, " ");
    const identifier = /(?:^|[^.\w$])([A-Za-z_$][\w$]*)/g;
    let found: RegExpExecArray | null;
    while ((found = identifier.exec(expression)) !== null) {
      if (!WXML_KEYWORDS.has(found[1])) keys.add(found[1]);
    }
  }
  return [...keys].sort();
}
