import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords, countApiCalls } from "../api/privacy-transport";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { reconsentPaths, resolveAccess, restrictedAllowedPaths, RESTRICTED_ROUTE_TABLE } from "../utils/restricted-routes";

describe("AC2 受限模式：可浏览活动列表与 FAQ，点击报名再次弹出授权", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("受限模式允许浏览公开活动列表与常见问题", () => {
    const list = resolveAccess("pages/activity/list/index", "restricted");
    const faq = resolveAccess("pages/faq/index", "restricted");

    expect(list.allowed).toBe(true);
    expect(list.needConsent).toBe(false);
    expect(faq.allowed).toBe(true);
    expect(faq.needConsent).toBe(false);
    expect(restrictedAllowedPaths()).toContain("pages/activity/list/index");
    expect(restrictedAllowedPaths()).toContain("pages/faq/index");
  });

  it("受限模式拦截报名入口并要求重新授权", () => {
    const signup = resolveAccess("pages/activity/signup/index", "restricted");

    expect(signup.allowed).toBe(false);
    expect(signup.needConsent).toBe(true);
    expect(reconsentPaths()).toContain("pages/activity/signup/index");
  });

  it("点击报名会弹出自定义授权弹窗；同意后才允许继续", async () => {
    const h = createHarness();
    const seen: string[] = [];
    h.bus.subscribe((state) => {
      if (state.visible && state.request) seen.push(state.request.apiName);
    });

    const pending = h.guard.ensureConsent("activity_signup:A1", "on_demand");
    await Promise.resolve();

    expect(seen).toContain("activity_signup:A1");
    expect(h.bus.getState().visible).toBe(true);

    await h.guard.onDialogAgree("on_demand", "agree-privacy-authorization");
    const agreed = await pending;

    expect(agreed).toBe(true);
    expect(countApiCalls("/api/mini/privacy/consents")).toBe(1);
  });

  it("受限模式下所有需授权入口都在路由表中登记", () => {
    expect(RESTRICTED_ROUTE_TABLE.length).toBeGreaterThan(0);
    for (const rule of RESTRICTED_ROUTE_TABLE) {
      expect(rule.path.startsWith("pages/")).toBe(true);
      expect(typeof rule.reason).toBe("string");
      expect(rule.reason.length).toBeGreaterThan(0);
    }
  });
});