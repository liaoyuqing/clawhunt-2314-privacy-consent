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

export interface WxSurface {
  getPrivacySetting(opts: { success: (res: PrivacySetting) => void; fail?: (err: unknown) => void }): void;
  onNeedPrivacyAuthorization(cb: NeedHandler): void;
  offNeedPrivacyAuthorization(cb: unknown): void;
  openPrivacyContract(opts?: { success?: (res: unknown) => void; fail?: (err: unknown) => void }): void;
  showToast(opts: ToastCall): void;
  request(opts: { success?: (res: { data: unknown }) => void; fail?: (err: unknown) => void }): void;
  getPhoneNumber(opts?: { success?: (res: Record<string, unknown>) => void }): void;
  chooseMedia(opts?: { success?: (res: Record<string, unknown>) => void }): void;
  scanCode(opts?: { success?: (res: Record<string, unknown>) => void }): void;
  getLocation(opts?: { success?: (res: Record<string, unknown>) => void }): void;
  getStorageSync(key: string): string;
  setStorageSync(key: string, value: string): void;
  removeStorageSync(key: string): void;
  reLaunch(opts: { url: string }): void;
  navigateTo(opts: { url: string }): void;
}

/** 微信隐私接口：同意前不得被调用。 */
export const PRIVACY_WX_APIS = ["getPhoneNumber", "chooseMedia", "scanCode", "getLocation"] as const;

export interface WxMock {
  /** 传给 PrivacyGuard 的 wx 表面 */
  surface: WxSurface;
  privacySetting: PrivacySetting;
  onNeedPrivacyAuthorizationCalls: number;
  openPrivacyContractCalls: number;
  toasts: ToastCall[];
  nativeResolutions: Array<{ event: string; buttonId: string }>;
  /** 被调用过的微信隐私接口名（按调用顺序） */
  privacyApiCalls: string[];
  setPrivacySetting(setting: Partial<PrivacySetting>): void;
  triggerNeedPrivacyAuthorization(event?: unknown): void;
  reset(): void;
}

/** 全局 wx mock：覆盖 getPrivacySetting / onNeedPrivacyAuthorization / openPrivacyContract / showToast 与隐私接口。 */
export function installWxMock(options?: {
  needAuthorization?: boolean;
  needPrivacyAuthorization?: boolean;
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
  };

  const privacyApiStub = (name: string) => (opts?: {
    success?: (res: Record<string, unknown>) => void;
    fail?: (err: { errMsg?: string }) => void;
  }) => {
    state.privacyApiCalls.push(name);
    if (opts && opts.success) opts.success({ code: "mock-" + name });
  };

  const surface: WxSurface = {
    getPrivacySetting(opts) {
      opts.success({
        needAuthorization: state.privacySetting.needAuthorization,
        needPrivacyAuthorization: state.privacySetting.needPrivacyAuthorization,
      });
    },
    onNeedPrivacyAuthorization(cb: NeedHandler) {
      state.onNeedPrivacyAuthorizationCalls++;
      handlers.push(cb);
    },
    offNeedPrivacyAuthorization(cb: unknown) {
      const idx = handlers.indexOf(cb as NeedHandler);
      if (idx >= 0) handlers.splice(idx, 1);
    },
    openPrivacyContract(opts) {
      state.openPrivacyContractCalls++;
      if (opts && opts.success) opts.success({});
    },
    showToast(opts: ToastCall) {
      state.toasts.push({ title: opts.title, icon: opts.icon, duration: opts.duration });
    },
    request(opts) {
      if (opts && opts.success) opts.success({ data: { code: 0, message: "ok", data: null } });
    },
    getPhoneNumber: privacyApiStub("getPhoneNumber"),
    chooseMedia: privacyApiStub("chooseMedia"),
    scanCode: privacyApiStub("scanCode"),
    getLocation: privacyApiStub("getLocation"),
    getStorageSync: () => "",
    setStorageSync: () => undefined,
    removeStorageSync: () => undefined,
    reLaunch: () => undefined,
    navigateTo: () => undefined,
  };

  g.wx = surface;

  const mock: WxMock = {
    surface,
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
    setPrivacySetting(setting: Partial<PrivacySetting>) {
      state.privacySetting = { ...state.privacySetting, ...setting };
    },
    triggerNeedPrivacyAuthorization(event?: unknown) {
      handlers.slice().forEach((h) => {
        const resolve = (arg: { event: string; buttonId: string }) => {
          state.nativeResolutions.push(arg);
        };
        h(resolve, event || { type: "needPrivacyAuthorization" });
      });
    },
    reset() {
      state.toasts.length = 0;
      state.nativeResolutions.length = 0;
      state.onNeedPrivacyAuthorizationCalls = 0;
      state.openPrivacyContractCalls = 0;
      state.privacyApiCalls.length = 0;
    },
  };
  return mock;
}

export function uninstallWxMock(): void {
  const g = globalThis as never as Record<string, unknown>;
  delete g.wx;
  delete g.__wxNeedHandlers;
}