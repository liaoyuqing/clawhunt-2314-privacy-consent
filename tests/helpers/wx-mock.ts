import type { PrivacySetting } from "../../utils/privacy-types";

export interface ToastCall {
  title: string;
  icon?: string;
  duration?: number;
}

export type NeedHandler = (
  resolve: (arg: { event: string; buttonId: string }) => void,
  event: unknown
) => void;

export type ControlledApiName = "getPhoneNumber" | "chooseMedia" | "scanCode" | "getLocation";

export interface ControlledApiOptions {
  success?: (res: Record<string, unknown>) => void;
  fail?: (err: { errMsg?: string }) => void;
  complete?: (res?: unknown) => void;
  [key: string]: unknown;
}

export interface WxSurface {
  getPrivacySetting(opts: { success: (res: PrivacySetting) => void; fail?: (err: unknown) => void }): void;
  /** 官方隐私授权事件：运行环境（真机 / 新基础库）才有；离线 mock 默认没有 */
  onNeedPrivacyAuthorization?(cb: NeedHandler): void;
  offNeedPrivacyAuthorization?(cb: unknown): void;
  openPrivacyContract(opts?: { success?: (res: unknown) => void; fail?: (err: unknown) => void }): void;
  showToast(opts: ToastCall): void;
  canIUse(schema: string): boolean;
  request(opts: { success?: (res: { data: unknown }) => void; fail?: (err: unknown) => void }): void;
  getPhoneNumber(opts?: ControlledApiOptions): void;
  chooseMedia(opts?: ControlledApiOptions): void;
  scanCode(opts?: ControlledApiOptions): void;
  getLocation(opts?: ControlledApiOptions): void;
  getStorageSync(key: string): string;
  setStorageSync(key: string, value: string): void;
  removeStorageSync(key: string): void;
  reLaunch(opts: { url: string }): void;
  navigateTo(opts: { url: string }): void;
}

/** 微信隐私接口：同意前不得被调用。 */
export const PRIVACY_WX_APIS: ControlledApiName[] = ["getPhoneNumber", "chooseMedia", "scanCode", "getLocation"];

export interface WxMock {
  /** 传给 PrivacyGuard 的 wx 表面 */
  surface: WxSurface;
  /** 全局 wx 宿主：守卫在这里改写受控接口 */
  host: Record<string, unknown>;
  privacySetting: PrivacySetting;
  onNeedPrivacyAuthorizationCalls: number;
  openPrivacyContractCalls: number;
  toasts: ToastCall[];
  nativeResolutions: Array<{ event: string; buttonId: string }>;
  /** 已经触达原生实现的受控接口（按调用顺序） */
  privacyApiCalls: string[];
  /** 官方事件按 disagree 结算后，原调用收到的失败 errMsg */
  officialFailures: string[];
  /** 守卫改写后被调用的受控接口（无论是否放行到原生实现） */
  guardedApiAttempts: string[];
  /** wx.navigateTo 的目标（按调用顺序），用于断言"没跳转" */
  navigations: string[];
  /** wx.reLaunch 的目标（按调用顺序） */
  relaunches: string[];
  /** 原生能力探测结果：true 表示支持 button.open-type.agreePrivacyAuthorization */
  nativeAgreeSupported: boolean;
  setPrivacySetting(setting: Partial<PrivacySetting>): void;
  setNativeAgreeSupported(supported: boolean): void;
  triggerNeedPrivacyAuthorization(event?: unknown): void;
  /**
   * 触发官方事件，并登记一个「平台已发起、正等授权结果」的原调用：
   * resolve(agree) 走成功、resolve(disagree) 走失败，用于断言原调用不会永久挂起。
   */
  triggerNeedPrivacyAuthorizationForCall(api: ControlledApiName, opts: ControlledApiOptions): void;
  /** 替换某个受控接口的原生实现，用于断言「同意后确实透传到原生实现」 */
  setNativeImplementation(name: ControlledApiName, impl: (opts?: ControlledApiOptions) => void): void;
  reset(): void;
}

/** 全局 wx mock：覆盖 getPrivacySetting / onNeedPrivacyAuthorization / openPrivacyContract / showToast 与隐私接口。 */
export function installWxMock(options?: {
  needAuthorization?: boolean;
  needPrivacyAuthorization?: boolean;
  /** 是否模拟支持原生 agreePrivacyAuthorization 按钮能力，默认 false（离线环境） */
  nativeAgreeSupported?: boolean;
  /**
   * 是否模拟运行环境提供官方 wx.onNeedPrivacyAuthorization。
   * 默认 false：模拟离线 / 旧基础库环境，守卫会走兜底改写分支。
   * 设为 true 可模拟真机（official 模式，守卫只注册官方事件、不替换 wx 上的任何函数，只注册官方事件监听）。
   */
  hasOfficialEvent?: boolean;
}): WxMock {
  const g = globalThis as never as Record<string, unknown>;
  const handlers: NeedHandler[] = [];
  g.__wxNeedHandlers = handlers;

  const state = {
    privacySetting: {
      needAuthorization: options ? !!options.needAuthorization : false,
      needPrivacyAuthorization: options ? !!options.needPrivacyAuthorization : false,
    },
    onNeedPrivacyAuthorizationCalls: 0,
    openPrivacyContractCalls: 0,
    toasts: [] as ToastCall[],
    nativeResolutions: [] as Array<{ event: string; buttonId: string }>,
    privacyApiCalls: [] as string[],
    officialFailures: [] as string[],
    guardedApiAttempts: [] as string[],
    navigations: [] as string[],
    relaunches: [] as string[],
    nativeAgreeSupported: options ? !!options.nativeAgreeSupported : false,
  };

  const natives: Record<string, (opts?: ControlledApiOptions) => void> = {};
  const pendingCalls: Array<{ api: ControlledApiName; opts: ControlledApiOptions }> = [];

  const defaultNative = (name: string) => (opts?: ControlledApiOptions) => {
    state.privacyApiCalls.push(name);
    if (opts && opts.success) opts.success({ code: "mock-" + name });
  };

  for (const name of PRIVACY_WX_APIS) {
    natives[name] = defaultNative(name);
  }

  const hasOfficialEvent = options ? !!options.hasOfficialEvent : false;

  const surface: WxSurface = {
    getPrivacySetting(opts) {
      opts.success({
        needAuthorization: state.privacySetting.needAuthorization,
        needPrivacyAuthorization: state.privacySetting.needPrivacyAuthorization,
      });
    },
    ...(hasOfficialEvent
      ? {
          onNeedPrivacyAuthorization(cb: NeedHandler) {
            state.onNeedPrivacyAuthorizationCalls++;
            handlers.push(cb);
          },
          offNeedPrivacyAuthorization(cb: unknown) {
            const idx = handlers.indexOf(cb as NeedHandler);
            if (idx >= 0) handlers.splice(idx, 1);
          },
        }
      : {}),
    openPrivacyContract(opts) {
      state.openPrivacyContractCalls++;
      if (opts && opts.success) opts.success({});
    },
    showToast(opts: ToastCall) {
      state.toasts.push({ title: opts.title, icon: opts.icon, duration: opts.duration });
    },
    canIUse(schema: string) {
      if (schema.indexOf("agreePrivacyAuthorization") >= 0) return state.nativeAgreeSupported;
      return true;
    },
    request(opts) {
      if (opts && opts.success) opts.success({ data: { code: 0, message: "ok", data: null } });
    },
    getPhoneNumber: (opts?: ControlledApiOptions) => natives.getPhoneNumber(opts),
    chooseMedia: (opts?: ControlledApiOptions) => natives.chooseMedia(opts),
    scanCode: (opts?: ControlledApiOptions) => natives.scanCode(opts),
    getLocation: (opts?: ControlledApiOptions) => natives.getLocation(opts),
    getStorageSync: () => "",
    setStorageSync: () => undefined,
    removeStorageSync: () => undefined,
    reLaunch(opts: { url: string }) {
      state.relaunches.push(opts.url);
    },
    navigateTo(opts: { url: string }) {
      state.navigations.push(opts.url);
    },
  };

  g.wx = surface;

  const mock: WxMock = {
    surface,
    host: surface as unknown as Record<string, unknown>,
    get privacySetting() {
      return state.privacySetting;
    },
    get onNeedPrivacyAuthorizationCalls() {
      return state.onNeedPrivacyAuthorizationCalls;
    },
    get openPrivacyContractCalls() {
      return state.openPrivacyContractCalls;
    },
    get toasts() {
      return state.toasts;
    },
    get nativeResolutions() {
      return state.nativeResolutions;
    },
    get privacyApiCalls() {
      return state.privacyApiCalls;
    },
    get officialFailures() {
      return state.officialFailures;
    },
    get guardedApiAttempts() {
      return state.guardedApiAttempts;
    },
    get navigations() {
      return state.navigations;
    },
    get relaunches() {
      return state.relaunches;
    },
    get nativeAgreeSupported() {
      return state.nativeAgreeSupported;
    },
    setPrivacySetting(setting: Partial<PrivacySetting>) {
      state.privacySetting = { ...state.privacySetting, ...setting };
    },
    setNativeAgreeSupported(supported: boolean) {
      state.nativeAgreeSupported = supported;
    },
    triggerNeedPrivacyAuthorization(event?: unknown) {
      handlers.slice().forEach((h) => {
        const resolve = (arg: { event: string; buttonId: string }) => {
          state.nativeResolutions.push(arg);
        };
        h(resolve, event || { type: "needPrivacyAuthorization" });
      });
    },
    triggerNeedPrivacyAuthorizationForCall(api: ControlledApiName, opts: ControlledApiOptions) {
      pendingCalls.push({ api, opts });
      handlers.slice().forEach((h) => {
        const resolve = (arg: { event: string; buttonId: string }) => {
          state.nativeResolutions.push(arg);
          const waiting = pendingCalls.splice(0, pendingCalls.length);
          for (const call of waiting) {
            if (arg.event === "agree") {
              state.privacyApiCalls.push(call.api);
              if (call.opts.success) call.opts.success({ code: "mock-" + call.api });
            } else {
              const errMsg = call.api + ":fail privacy authorization denied";
              state.officialFailures.push(errMsg);
              if (call.opts.fail) call.opts.fail({ errMsg });
            }
            if (call.opts.complete) call.opts.complete();
          }
        };
        h(resolve, { type: "needPrivacyAuthorization" });
      });
    },
    setNativeImplementation(name: ControlledApiName, impl: (opts?: ControlledApiOptions) => void) {
      natives[name] = impl;
    },
    reset() {
      state.toasts.length = 0;
      state.nativeResolutions.length = 0;
      state.onNeedPrivacyAuthorizationCalls = 0;
      state.openPrivacyContractCalls = 0;
      state.privacyApiCalls.length = 0;
      state.officialFailures.length = 0;
      state.guardedApiAttempts.length = 0;
      state.navigations.length = 0;
      state.relaunches.length = 0;
    },
  };
  return mock;
}

export function uninstallWxMock(): void {
  const g = globalThis as never as Record<string, unknown>;
  delete g.wx;
  delete g.__wxNeedHandlers;
}
