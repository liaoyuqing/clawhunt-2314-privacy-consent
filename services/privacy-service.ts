import { createMockState, createMockTransport, type MockPrivacyState, type MockScenario } from "../api/privacy-mock";
import { createPrivacyApiClient } from "../api/privacy-client";
import { createWxStore } from "../utils/consent-store";
import { privacyDialogBus } from "../utils/privacy-dialog-bus";
import { PrivacyGuard, type GuardLogger } from "../utils/privacy-guard";
import { wxHookHost, wxSurface } from "../utils/wx-surface";
import type { StartupDecision } from "../utils/privacy-types";

export interface PrivacyService {
  guard: PrivacyGuard;
  mockState: MockPrivacyState;
  logger: GuardLogger;
  /** 本轮 install 的工作模式：official 官方事件优先 / fallback 兜底改写 / none */
  privacyMode: 'official' | 'fallback' | 'none';
  /** 启动拦截结论（boot 之后可读） */
  decision: StartupDecision | null;
  /** 启动拦截 promise：首页渲染前用它等待结论 */
  bootPromise: Promise<StartupDecision | null>;
}

const consoleLogger: GuardLogger = {
  info: (message) => console.log("[privacy]", message),
  warn: (message) => console.warn("[privacy]", message),
};

let instance: PrivacyService | null = null;

/** 单例装配：默认使用 mock 传输层，对接真实后端见 README「对接点」一节。 */
export function getPrivacyService(): PrivacyService {
  if (!instance) {
    instance = createPrivacyService();
  }
  return instance;
}

export function createPrivacyService(scenario?: MockScenario): PrivacyService {
  const mockState = createMockState(scenario);
  const api = createPrivacyApiClient(createMockTransport(mockState));
  const service: PrivacyService = {
    guard: new PrivacyGuard({ api, store: createWxStore(), logger: consoleLogger, dialogBus: privacyDialogBus }),
    mockState,
    logger: consoleLogger,
    privacyMode: 'none',
    decision: null,
    bootPromise: Promise.resolve(null),
  };
  return service;
}

/**
 * 执行启动拦截：注册 wx.onNeedPrivacyAuthorization 并读取隐私设置与同意状态。
 * 结果写入 service.decision，首页通过 whenBooted() 等待。
 */
export function bootPrivacyService(service: PrivacyService): Promise<StartupDecision | null> {
  const surface = wxSurface();
  // 特性探测：运行环境是否提供官方 wx.onNeedPrivacyAuthorization。
  // 官方能力强（真机 / 新基础库）→ 只注册官方事件，绝不改写 wx；
  // 只有拿不到官方能力（mock / 离线 / 旧基础库）才兜底改写受控接口。
  const hasOfficialPrivacyEvent = typeof surface.onNeedPrivacyAuthorization === 'function';
  const status = service.guard.install(surface, hasOfficialPrivacyEvent ? undefined : wxHookHost());
  service.privacyMode = status.mode;
  service.bootPromise = service.guard
    .boot(surface)
    .then((decision) => {
      service.decision = decision;
      return decision;
    })
    .catch((err) => {
      service.logger.warn("启动拦截判定失败：" + String(err));
      return null;
    });
  return service.bootPromise;
}

/** 等待启动拦截结论（首页渲染前调用）。 */
export function whenBooted(service: PrivacyService): Promise<StartupDecision | null> {
  return service.bootPromise;
}

/**
 * 按指定 mock 场景重建服务（开发者工具模拟器复现场景用）。
 * 场景见 api/privacy-mock.ts 的 MockScenario。
 */
export function resetPrivacyService(scenario?: MockScenario): PrivacyService {
  instance = createPrivacyService(scenario);
  return instance;
}

/** 测试用：注入自定义装配。 */
export function setPrivacyService(service: PrivacyService | null): void {
  instance = service;
}