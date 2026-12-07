import type { WxPrivacySurface } from "../../utils/privacy-guard";

/** 平台侧受控接口的回调：与微信 wx.chooseMedia / wx.getPhoneNumber 的成功失败回调同形。 */
export interface PlatformSuccess {
  tempFiles?: Array<{ tempFilePath?: string; size?: number }>;
  code?: string;
  [key: string]: unknown;
}

export interface PlatformFailure {
  errMsg: string;
}

export interface PlatformCallOptions {
  success?: (res: PlatformSuccess) => void;
  fail?: (err: PlatformFailure) => void;
  complete?: () => void;
}

/** 平台调用受控接口时抛给 onNeedPrivacyAuthorization 的事件对象。 */
export interface PlatformEvent {
  api: string;
  trigger: string;
  buttonId: string;
}

/** 官方 resolve 的签名：只能传 { event: agree | disagree, buttonId }。 */
export type PrivacyResolve = (arg: { event: string; buttonId: string }) => void;

export type NeedPrivacyHandler = (resolve: PrivacyResolve, event: PlatformEvent) => void;

export interface PlatformRequestOptions {
  url: string;
  method?: string;
  data?: unknown;
  success?: (res: { data: unknown; statusCode: number }) => void;
  fail?: (err: { errMsg: string }) => void;
  complete?: () => void;
}

export interface PlatformWx extends WxPrivacySurface {
  /** 零请求断言的探针：授权页在同意前调用它即视为联网。 */
  request(opts: PlatformRequestOptions): void;
  chooseMedia(opts: PlatformCallOptions): void;
  getPhoneNumber(opts: PlatformCallOptions): void;
  navigateTo(opts: { url: string }): void;
  reLaunch(opts: { url: string }): void;
  getStorageSync(key: string): string;
  setStorageSync(key: string, value: string): void;
  removeStorageSync(key: string): void;
}

export interface FakePlatform {
  wx: PlatformWx;
  handlers: NeedPrivacyHandler[];
  events: PlatformEvent[];
  natives: string[];
  resolutions: Array<{ event: string; buttonId: string }>;
  toasts: string[];
  navigations: string[];
  relaunches: string[];
  contractOpens: string[];
  /** 所有 wx.request 调用：AC1 断言同意前恒为空。 */
  requests: Array<{ url: string; method: string }>;
  settings: { needAuthorization: boolean };
  setNeedAuthorization(value: boolean): void;
  /** 假平台的本地存储快照（createWxStore 读写的就是它）。 */
  storage: Map<string, string>;
}

interface RoundCall {
  api: string;
  opts: PlatformCallOptions;
}

interface Round {
  calls: RoundCall[];
  settled: boolean;
  resolve: PrivacyResolve;
}

/**
 * 假平台：按微信官方隐私语义驱动受控接口。
 * 1) 小程序调用 chooseMedia / getPhoneNumber 时，平台先查隐私授权状态；
 * 2) 未授权则先调用已注册的 onNeedPrivacyAuthorization 回调，再把 resolve 交给它；
 * 3) 只有收到 resolve({ event: "agree" }) 才执行原生实现，收到 disagree 则原调用 fail。
 * 同一轮等待中重复触发复用同一个 resolve，因此不会产生第二个授权轮次。
 */
export function createFakePlatform(): FakePlatform {
  const handlers: NeedPrivacyHandler[] = [];
  const events: PlatformEvent[] = [];
  const natives: string[] = [];
  const resolutions: Array<{ event: string; buttonId: string }> = [];
  const toasts: string[] = [];
  const navigations: string[] = [];
  const relaunches: string[] = [];
  const contractOpens: string[] = [];
  const requests: Array<{ url: string; method: string }> = [];
  const settings = { needAuthorization: true };
  // 假平台只提供平台能力：本地存储按 wx.setStorageSync / getStorageSync 的真实语义工作。
  const storage = new Map<string, string>();
  let round: Round | null = null;

  const nativeResult = (api: string): PlatformSuccess =>
    api === "getPhoneNumber" ? { code: "mock-phone-code" } : { tempFiles: [{ tempFilePath: "mock://media-0001.png" }] };

  const settle = (arg: { event: string; buttonId: string }): void => {
    const active = round;
    if (!active || active.settled) return;
    active.settled = true;
    resolutions.push({ event: arg.event, buttonId: arg.buttonId });
    for (const call of active.calls) {
      if (arg.event === "agree") {
        settings.needAuthorization = false;
        natives.push(call.api);
        if (call.opts.success) call.opts.success(nativeResult(call.api));
      } else if (call.opts.fail) {
        call.opts.fail({ errMsg: call.api + ":fail privacy authorization denied" });
      }
      if (call.opts.complete) call.opts.complete();
    }
    round = null;
  };

  const request = (api: string, opts: PlatformCallOptions): void => {
    const event: PlatformEvent = { api, trigger: "api", buttonId: "" };
    if (round && !round.settled) {
      round.calls.push({ api, opts });
      events.push(event);
      handlers.slice().forEach((handler) => handler(round!.resolve, event));
      return;
    }
    if (!settings.needAuthorization) {
      natives.push(api);
      if (opts.success) opts.success(nativeResult(api));
      if (opts.complete) opts.complete();
      return;
    }
    events.push(event);
    const created: Round = { calls: [{ api, opts }], settled: false, resolve: () => undefined };
    created.resolve = (arg) => settle(arg);
    round = created;
    handlers.slice().forEach((handler) => handler(created.resolve, event));
  };

  const wx: PlatformWx = {
    getPrivacySetting: (opts) =>
      opts.success({
        needAuthorization: settings.needAuthorization,
        needPrivacyAuthorization: settings.needAuthorization,
      }),
    onNeedPrivacyAuthorization: (cb) => {
      handlers.push(cb);
    },
    offNeedPrivacyAuthorization: (cb) => {
      const index = handlers.indexOf(cb as NeedPrivacyHandler);
      if (index >= 0) handlers.splice(index, 1);
    },
    showToast: (opts) => {
      toasts.push(opts.title);
    },
    openPrivacyContract: (opts) => {
      contractOpens.push("openPrivacyContract");
      if (opts && opts.success) opts.success({});
    },
    canIUse: (schema) => schema === "button.open-type.agreePrivacyAuthorization",
    request: (opts) => {
      requests.push({ url: opts.url, method: opts.method || "GET" });
      if (opts.success) opts.success({ data: null, statusCode: 200 });
      if (opts.complete) opts.complete();
    },
    chooseMedia: (opts) => request("chooseMedia", opts),
    getPhoneNumber: (opts) => request("getPhoneNumber", opts),
    navigateTo: (opts) => {
      navigations.push(opts.url);
    },
    reLaunch: (opts) => {
      relaunches.push(opts.url);
    },
    getStorageSync: (key) => (storage.has(key) ? (storage.get(key) as string) : ""),
    setStorageSync: (key, value) => {
      storage.set(key, String(value));
    },
    removeStorageSync: (key) => {
      storage.delete(key);
    },
  };

  return {
    wx,
    handlers,
    events,
    natives,
    resolutions,
    toasts,
    navigations,
    relaunches,
    contractOpens,
    requests,
    settings,
    storage,
    setNeedAuthorization: (value: boolean) => {
      settings.needAuthorization = value;
    },
  };
}
