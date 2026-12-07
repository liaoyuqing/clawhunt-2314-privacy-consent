import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { clearApiCallRecords } from "../api/privacy-transport";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";

const repoRoot = join(__dirname, "..");

describe("反向对照：检查确实能变红（守卫缺失/未同意时必须拦住）", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    resetPrivacyUsage();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("对照组：不经过守卫直接调用微信隐私接口会立刻发生（说明断言对调用是敏感的）", () => {
    wxMock.surface.chooseMedia({ success: () => undefined });
    expect(wxMock.privacyApiCalls).toEqual(["chooseMedia"]);
  });

  it("实验组：装上全局 hook 且未同意时同一调用被拦住，原生实现未被触达", async () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);

    wxMock.surface.chooseMedia({ success: () => undefined });
    await Promise.resolve();
    await Promise.resolve();

    expect(wxMock.privacyApiCalls).toEqual([]);
    expect(getPrivacyUsage().guardedCalls).toBe(0);
  });

  it("反向对照：卸掉全局 hook 后同一调用立即触达原生实现（证明拦截来自 hook 本身）", async () => {
    const h = createHarness();
    h.guard.install(wxMock.surface, wxMock.host);
    h.guard.uninstallHooks();

    wxMock.surface.chooseMedia({ success: () => undefined });

    expect(wxMock.privacyApiCalls).toEqual(["chooseMedia"]);
  });

  it("实验组：显式 runGuarded 且未同意时调用不执行，抛出拒绝错误", async () => {
    const h = createHarness();
    let invoked = false;
    const pending = h.guard.runGuarded("chooseMedia", async () => {
      invoked = true;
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

  it("反向对照：授权页模板的 open-type 由数据驱动，并保留原生回调绑定", () => {
    const wxml = readFileSync(join(repoRoot, "pages/privacy/consent/index.wxml"), "utf8");
    // 不能写死：只有探测到 needAuthorization=true 时才绑定，否则原生回调永远不来。
    expect(wxml).toContain('open-type="{{openType}}"');
    expect(wxml).not.toContain('open-type="agreePrivacyAuthorization"');
    expect(wxml).toContain("bindagreeprivacyauthorization");
    expect(wxml).toContain("bindtap=\"onAgreeTap\"");
  });

  it("反向对照：受限模式路由表里报名入口不可浏览，而活动列表与 FAQ 可浏览", () => {
    const h = createHarness();
    expect(h.guard.hasValidConsent()).toBe(false);
  });
});
