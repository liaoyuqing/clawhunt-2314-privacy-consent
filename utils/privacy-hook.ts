import type { GuardedApiName } from './privacy-types';

/**
 * 受控隐私接口清单：这些接口在取得用户同意之前不得触达原生实现。
 * getPhoneNumber 在微信里主要由按钮事件下发手机号凭证，
 * 若当前基础库没有同名 wx 方法，运行时会把它记为 absent（无需改写）。
 */
export const CONTROLLED_WX_APIS: GuardedApiName[] = ['getPhoneNumber', 'chooseMedia', 'scanCode', 'getLocation'];

/** 全局 wx 对象：守卫在这里改写受控接口。 */
export interface ControlledApiHost {
  [key: string]: unknown;
}

export interface HookedApiSnapshot {
  name: GuardedApiName;
  /** 改写前的原生实现，uninstall 时原样还原 */
  original: unknown;
  /** 改写后装到 wx 上的实现 */
  hooked: unknown;
}

export interface ControlledApiOptions {
  success?: (res: Record<string, unknown>) => void;
  fail?: (err: { errMsg?: string }) => void;
  complete?: (res?: unknown) => void;
  [key: string]: unknown;
}

export interface PrivacyHookDelegate {
  /** 当前是否已取得有效同意 */
  hasValidConsent(): boolean;
  /** 未取得同意时请求授权：返回 true 表示允许继续调用原生实现 */
  requestConsent(apiName: GuardedApiName): Promise<boolean>;
  /** 放行到原生实现时记一次受控调用 */
  onAllowed(apiName: GuardedApiName): void;
  /** 用户拒绝时提示用户 */
  onRejected(apiName: GuardedApiName): void;
}

export interface HookInstallResult {
  /** 已改写并生效的受控接口 */
  snapshots: HookedApiSnapshot[];
  /** 当前运行环境没有该 wx 方法（无需改写） */
  absent: GuardedApiName[];
  /** 存在但不允许改写的受控接口 */
  failed: GuardedApiName[];
}

/**
 * 全局改写受控隐私接口：
 * - 已同意：透传原生实现，并记录一次受控调用；
 * - 未同意：绝不调用原生实现，改为走授权流程（弹窗），同意后才补发原调用；
 * - 拒绝：走 fail 回调并提示，原生实现始终未被触达。
 */
export function installPrivacyHooks(host: ControlledApiHost, delegate: PrivacyHookDelegate): HookInstallResult {
  const snapshots: HookedApiSnapshot[] = [];
  const absent: GuardedApiName[] = [];
  const failed: GuardedApiName[] = [];
  for (const name of CONTROLLED_WX_APIS) {
    const original = host[name];
    if (typeof original !== 'function') {
      absent.push(name);
      continue;
    }
    const hooked = createHookedApi(name, original as (opts?: ControlledApiOptions) => void, delegate);
    try {
      host[name] = hooked;
    } catch (e) {
      failed.push(name);
      continue;
    }
    if (host[name] !== hooked) {
      // 该基础库不允许改写此接口：还原原实现，交由 runGuarded 兼容层兜底。
      try {
        host[name] = original;
      } catch (e) {
        /* 忽略 */
      }
      failed.push(name);
      continue;
    }
    snapshots.push({ name, original, hooked });
  }
  return { snapshots, absent, failed };
}

/** 把受控接口还原为改写前的原生实现。 */
export function restorePrivacyHooks(host: ControlledApiHost, snapshots: HookedApiSnapshot[]): void {
  for (const snapshot of snapshots) {
    try {
      host[snapshot.name] = snapshot.original;
    } catch (e) {
      /* 忽略 */
    }
  }
}

function createHookedApi(
  name: GuardedApiName,
  original: (opts?: ControlledApiOptions) => void,
  delegate: PrivacyHookDelegate
): (opts?: ControlledApiOptions) => void {
  return function hookedPrivacyApi(this: unknown, opts?: ControlledApiOptions): void {
    const self = this;
    const options: ControlledApiOptions = opts || {};
    if (delegate.hasValidConsent()) {
      delegate.onAllowed(name);
      original.call(self, options);
      return;
    }
    // 未同意：原生实现不得被触达，先走授权流程。
    void delegate.requestConsent(name).then((allowed) => {
      if (allowed) {
        delegate.onAllowed(name);
        original.call(self, options);
        return;
      }
      delegate.onRejected(name);
      const errMsg = 'privacy guard: ' + name + ' 已取消（用户未同意隐私授权）';
      if (options.fail) options.fail({ errMsg });
      if (options.complete) options.complete({ errMsg });
    });
  };
}
