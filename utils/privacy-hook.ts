import type { GuardedApiName } from './privacy-types';

/**
 * 受控隐私接口清单：这些接口在取得用户同意之前不得触达原生实现。
 * 仅在拿不到官方 wx.onNeedPrivacyAuthorization 的运行环境里，才用本模块做兜底改写。
 * getPhoneNumber 在微信里主要由按钮事件下发手机号凭证，
 * 若当前基础库没有同名 wx 方法，运行时会把它记为 absent（无需改写）。
 */
export const CONTROLLED_WX_APIS: GuardedApiName[] = ['getPhoneNumber', 'chooseMedia', 'scanCode', 'getLocation'];

/** 全局 wx 对象：兜底模式在这里改写受控接口。 */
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
  /** 每次判定都现读状态；实现方内部异常必须按「未同意」处理（fail-closed） */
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

/** 兜底改写的标记位：已改写过的函数再次安装时直接跳过，避免重复包装。 */
const HOOK_MARK = '__privacyGuardHooked__';

function isAlreadyHooked(fn: unknown): boolean {
  return typeof fn === 'function' && (fn as unknown as Record<string, unknown>)[HOOK_MARK] === true;
}

/**
 * 兜底改写受控隐私接口（仅在官方 onNeedPrivacyAuthorization 不可用时使用）：
 * - 已同意：透传原生实现，并记录一次受控调用；
 * - 未同意：绝不调用原生实现，改为走授权流程（弹窗），同意后再次校验状态才补发原调用；
 * - 拒绝：走 fail 回调并提示，原生实现始终未被触达；
 * - 任何内部异常都被捕获，转成 fail 回调，绝不穿透到原生实现。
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
    if (isAlreadyHooked(original)) {
      // 幂等：已经兜底改写过的接口不再重复包装。
      const prev = (original as unknown as Record<string, unknown>)[HOOK_MARK + '_original'];
      snapshots.push({ name, original: prev, hooked: original });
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
      // 该基础库不允许改写此接口：还原原实现，交由显式 runGuarded 兜底。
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

/**
 * 把受控接口还原为改写前的原生实现。
 * 逐个校验宿主上的函数确实还是我们装上去的那个，才写回原实现，
 * 避免覆盖其它逻辑在此期间替换过的实现；还原后标记位随之消失。
 */
export function restorePrivacyHooks(host: ControlledApiHost, snapshots: HookedApiSnapshot[]): void {
  for (const snapshot of snapshots) {
    try {
      if (host[snapshot.name] === snapshot.hooked) {
        host[snapshot.name] = snapshot.original;
      }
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
  const hooked = function hookedPrivacyApi(this: unknown, opts?: ControlledApiOptions): void {
    const self = this;
    const options: ControlledApiOptions = opts || {};
    try {
      if (delegate.hasValidConsent()) {
        delegate.onAllowed(name);
        original.call(self, options);
        return;
      }
      // 未同意：原生实现不得被触达，先走授权流程。
      void delegate
        .requestConsent(name)
        .then((allowed) => {
          try {
            // 关键：等待期间同意状态可能被撤销，放行前必须再读一次。
            if (allowed && delegate.hasValidConsent()) {
              delegate.onAllowed(name);
              original.call(self, options);
              return;
            }
            rejectCall();
          } catch (e) {
            rejectCall(String(e));
          }
        })
        .catch((e) => rejectCall(String(e)));
    } catch (e) {
      rejectCall(String(e));
    }
    function rejectCall(reason?: string): void {
      try {
        delegate.onRejected(name);
      } catch (e) {
        /* 提示失败不影响拒绝语义 */
      }
      const errMsg = 'privacy guard: ' + name + ' 已取消（用户未同意隐私授权）' + (reason ? '：' + reason : '');
      if (options.fail) options.fail({ errMsg });
      if (options.complete) options.complete({ errMsg });
    }
  } as ((opts?: ControlledApiOptions) => void) & Record<string, unknown>;
  hooked[HOOK_MARK] = true;
  hooked[HOOK_MARK + '_original'] = original;
  return hooked;
}
