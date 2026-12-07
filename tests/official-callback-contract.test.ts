import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type NeedHandler, type WxMock } from "./helpers/wx-mock";

interface Resolution {
  event: string;
  buttonId?: string;
}

/**
 * 官方 wx.onNeedPrivacyAuthorization 的调用契约：
 * 平台传入 (resolve, event)，我们只调用 resolve({ event, buttonId }) 回传结果，
 * 回调本身不返回 Promise，也不存在 reject —— 这一点用结构断言固定下来，
 * 避免读者把「自己造的 Promise 守卫」误读成官方协议。
 */
describe("官方 wx.onNeedPrivacyAuthorization 回调契约", () => {
  let wxMock: WxMock;
  let h: Harness;

  beforeEach(() => {
    wxMock = installWxMock({ hasOfficialEvent: true });
    h = createHarness();
    h.guard.install(wxMock.surface);
  });

  afterEach(() => {
    uninstallWxMock();
  });

  function officialHandler(): NeedHandler {
    const handlers =
      (globalThis as unknown as { __wxNeedHandlers?: NeedHandler[] }).__wxNeedHandlers || [];
    expect(handlers).toHaveLength(1);
    return handlers[0];
  }

  it("注册的是官方双参数回调，调用后返回 undefined（从不返回 Promise）", () => {
    const handler = officialHandler();
    expect(typeof handler).toBe("function");
    // (resolve, event) 两个位置参数：不是 Promise executor，也不是单参数回调。
    expect(handler.length).toBe(2);

    const resolveSpy = (arg: Resolution) => arg;
    expect(typeof resolveSpy).toBe("function");
    const returned = handler(resolveSpy, { type: "needPrivacyAuthorization" }) as unknown;
    expect(returned).toBeUndefined();
    expect(returned).not.toBeInstanceOf(Promise);
  });

  it("同意时只回传 { event: \"agree\", buttonId }，对象形状固定且不含其它字段", async () => {
    const handler = officialHandler();
    const resolutions: Resolution[] = [];
    const returned = handler((arg: Resolution) => {
      resolutions.push(arg);
    }, { type: "needPrivacyAuthorization" }) as unknown;
    expect(returned).toBeUndefined();

    const state = h.bus.getState();
    expect(state.visible).toBe(true);
    expect(state.request?.apiName).toBe("onNeedPrivacyAuthorization");

    const result = await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    expect(result.ok).toBe(true);
    expect(resolutions).toHaveLength(1);
    expect(Object.keys(resolutions[0]).sort()).toEqual(["buttonId", "event"]);
    expect(resolutions[0].event).toBe("agree");
    expect(resolutions[0].buttonId).toBe("agree-privacy-authorization");
  });

  it("拒绝时只回传 { event: \"disagree\", buttonId }，同一轮不会二次 resolve", () => {
    const handler = officialHandler();
    const resolutions: Resolution[] = [];
    handler((arg: Resolution) => {
      resolutions.push(arg);
    }, { type: "needPrivacyAuthorization" });

    h.guard.onDialogReject("reject-privacy-authorization");
    expect(resolutions).toEqual([
      { event: "disagree", buttonId: "reject-privacy-authorization" },
    ]);
    expect(Object.keys(resolutions[0]).sort()).toEqual(["buttonId", "event"]);

    // 结算之后再点同意：resolve 已交回平台，不得再次调用。
    void h.guard.onDialogAgree("on_demand", "agree-privacy-authorization", "js");
    expect(resolutions).toHaveLength(1);
    expect(resolutions[0].event).toBe("disagree");
  });
});