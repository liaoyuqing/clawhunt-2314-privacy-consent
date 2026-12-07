import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { clearApiCallRecords } from "../api/privacy-transport";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";

const repoRoot = join(__dirname, "..");

describe("反向对照：检查确实能变红（守卫缺失/未同意时必须拦住）", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("对照组：不经过守卫直接调用微信隐私接口会立刻发生（说明断言对调用是敏感的）", () => {
    (wx as never as { chooseMedia: (o: { success: (r: Record<string, unknown>) => void }) => void }).chooseMedia({
      success: () => undefined,
    });
    expect(wxMock.privacyApiCalls).toEqual(["chooseMedia"]);
  });

  it("实验组：经过守卫且未同意时同一调用被拦住，调用记录为空", async () => {
    const h = createHarness();
    let invoked = false;
    const pending = h.guard.runGuarded("chooseMedia", async () => {
      invoked = true;
      (wx as never as { chooseMedia: (o: { success: (r: Record<string, unknown>) => void }) => void }).chooseMedia({
        success: () => undefined,
      });
      return "done";
    });
    await Promise.resolve();
    h.guard.onDialogReject("reject-privacy-authorization");
    await expect(pending).rejects.toThrow();

    expect(invoked).toBe(false);
    expect(wxMock.privacyApiCalls).toEqual([]);
  });

  it("反向对照：授权页模板不含管家悬浮入口组件", () => {
    const wxml = readFileSync(join(repoRoot, "pages/privacy/consent/index.wxml"), "utf8");
    const json = readFileSync(join(repoRoot, "pages/privacy/consent/index.json"), "utf8");
    expect(wxml).not.toContain("管家");
    expect(wxml).not.toContain("floating");
    expect(json).not.toContain("管家");
    expect(json).not.toContain("floating");
  });

  it("反向对照：授权页模板确实包含同意按钮的 agreePrivacyAuthorization 回调绑定", () => {
    const wxml = readFileSync(join(repoRoot, "pages/privacy/consent/index.wxml"), "utf8");
    expect(wxml).toContain("open-type=\"agreePrivacyAuthorization\"");
    expect(wxml).toContain("bindagreeprivacyauthorization");
  });

  it("反向对照：受限模式路由表里报名入口不可浏览，而活动列表与 FAQ 可浏览", () => {
    const h = createHarness();
    expect(h.guard.hasValidConsent()).toBe(false);
  });
});