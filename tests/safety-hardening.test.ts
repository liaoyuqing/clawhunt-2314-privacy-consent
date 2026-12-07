import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";
import {
  installPrivacyHooks,
  restorePrivacyHooks,
  CONTROLLED_WX_APIS,
  type HookedApiSnapshot,
  type PrivacyHookDelegate,
} from "../utils/privacy-hook";

/** 构造一个可控的伪 wx 宿主：记录原生实现被调用的次数。 */
function makeHost() {
  const calls: string[] = [];
  const host: Record<string, unknown> = {};
  for (const name of CONTROLLED_WX_APIS) {
    host[name] = function nativeImpl(this: unknown, opts?: { success?: (r?: unknown) => void }) {
      calls.push(name);
      if (opts && opts.success) opts.success({ ok: true });
    };
  }
  return { host, calls };
}

/** 构造一个可编程的 delegate（同意状态与等待中的审批 Promise 都由用例控制）。 */
function makeDelegate(initialConsent: boolean) {
  const box = { consent: initialConsent };
  let resolveConsent: (v: boolean) => void = () => undefined;
  const rejected: string[] = [];
  const delegate: PrivacyHookDelegate & { box: typeof box; resolve: (v: boolean) => void } = {
    box,
    hasValidConsent() {
      return box.consent;
    },
    requestConsent() {
      return new Promise<boolean>((r) => {
        resolveConsent = r;
      });
    },
    onAllowed() {
      /* 计数由 guard 层负责，这里忽略 */
    },
    onRejected(name) {
      rejected.push(name);
    },
    resolve(v: boolean) {
      resolveConsent(v);
    },
  };
  return { delegate, rejected, box };
}

const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

describe("隐私守卫 safety 加固（J2）：fail-closed / 幂等 / 还原 / 撤销竞态 / 异常不穿透", () => {
  describe("钩子层（installPrivacyHooks 直接驱动）", () => {
    it("safety-1 读取同意状态抛错时按未同意处理：原生实现不被调用，走 fail 回调", async () => {
      const { host, calls } = makeHost();
      const delegate: PrivacyHookDelegate = {
        hasValidConsent() {
          throw new Error("consent store unavailable");
        },
        requestConsent: async () => true,
        onAllowed() {},
        onRejected() {},
      };
      installPrivacyHooks(host as never, delegate);

      let failErr: { errMsg?: string } | null = null;
      (host.chooseMedia as (o: unknown) => void)({
        success: () => undefined,
        fail: (err: { errMsg?: string }) => {
          failErr = err;
        },
      });
      await flush();

      expect(calls).toEqual([]);
      expect(failErr).not.toBeNull();
      expect(failErr!.errMsg).toContain("chooseMedia");
    });

    it("safety-2 连续 install 两次不重复包装：第二次不改写、hookStatus.total 不变", () => {
      const h = createHarness();
      const wxMockInstall = installWxMock();
      try {
        const status1 = h.guard.install(wxMockInstall.surface, wxMockInstall.host);
        const hookedAfterFirst = wxMockInstall.surface.chooseMedia;
        const status2 = h.guard.install(wxMockInstall.surface, wxMockInstall.host);
        const hookedAfterSecond = wxMockInstall.surface.chooseMedia;

        expect(status1.total).toBe(4);
        expect(status2.total).toBe(4);
        expect(status1.mode).toBe("fallback");
        expect(status2.mode).toBe("fallback");
        expect(hookedAfterSecond).toBe(hookedAfterFirst);
      } finally {
        uninstallWxMock();
        resetPrivacyUsage();
      }
    });

    it("safety-3 restorePrivacyHooks 用快照逐个还原，宿主函数回到原始实现", () => {
      const { host } = makeHost();
      const originals: Record<string, unknown> = {};
      for (const name of CONTROLLED_WX_APIS) originals[name] = host[name];

      const { delegate } = makeDelegate(true);
      const result = installPrivacyHooks(host as never, delegate);
      for (const name of CONTROLLED_WX_APIS) expect(host[name]).not.toBe(originals[name]);

      restorePrivacyHooks(host as never, result.snapshots);
      for (const name of CONTROLLED_WX_APIS) expect(host[name]).toBe(originals[name]);
    });

    it("safety-4 等待授权期间同意状态被撤销：不得调用原生实现，走 fail 回调", async () => {
      const { host, calls } = makeHost();
      const { delegate, box } = makeDelegate(false);
      installPrivacyHooks(host as never, delegate);

      let failErr: { errMsg?: string } | null = null;
      (host.scanCode as (o: unknown) => void)({
        success: () => undefined,
        fail: (err: { errMsg?: string }) => {
          failErr = err;
        },
      });
      await flush();
      expect(calls).toEqual([]);

      // 用户在弹窗里点了同意（resolve(true)），但紧接着同意状态被撤销。
      delegate.resolve(true);
      box.consent = false;
      await flush();

      expect(calls).toEqual([]);
      expect(failErr).not.toBeNull();
    });

    it("safety-5 钩子内部异常不穿透给调用方：异常被捕获并转成 fail 回调", async () => {
      const { host, calls } = makeHost();
      const delegate: PrivacyHookDelegate = {
        hasValidConsent: () => false,
        requestConsent: () => Promise.reject(new Error("dialog bus broken")),
        onAllowed() {},
        onRejected() {},
      };
      installPrivacyHooks(host as never, delegate);

      let failErr: { errMsg?: string } | null = null;
      expect(() => {
        (host.getLocation as (o: unknown) => void)({
          success: () => undefined,
          fail: (err: { errMsg?: string }) => {
            failErr = err;
          },
        });
      }).not.toThrow();
      await flush();

      expect(calls).toEqual([]);
      expect(failErr).not.toBeNull();
      expect(failErr!.errMsg).toContain("dialog bus broken");
    });
  });

  describe("守卫层（PrivacyGuard 集成）", () => {
    let wxMock: WxMock;
    beforeEach(() => {
      resetPrivacyUsage();
      wxMock = installWxMock();
    });
    afterEach(() => {
      uninstallWxMock();
    });

    it("safety-6 uninstall 后 wx.chooseMedia 恢复为原始函数，且受控调用计数归零", () => {
      const original = wxMock.surface.chooseMedia;
      const h = createHarness();
      h.guard.install(wxMock.surface, wxMock.host);
      expect(h.guard.hookStatus().mode).toBe("fallback");
      expect(wxMock.surface.chooseMedia).not.toBe(original);

      h.guard.uninstallHooks();
      expect(h.guard.hookStatus().total).toBe(0);
      expect(wxMock.surface.chooseMedia).toBe(original);

      // 还原后调用直接到原生实现，受控计数保持 0
      wxMock.surface.chooseMedia({ success: () => undefined });
      expect(wxMock.privacyApiCalls).toEqual(["chooseMedia"]);
      expect(getPrivacyUsage().guardedCalls).toBe(0);
    });
  });
});
