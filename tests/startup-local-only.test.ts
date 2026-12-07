import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords, getApiCallRecords, getCallsByUrl, PRIVACY_API } from "../api/privacy-transport";
import type { PrivacyApiClient } from "../api/privacy-client";
import { createMemoryStore, writeStoredConsent } from "../utils/consent-store";
import { PrivacyGuard } from "../utils/privacy-guard";
import { PRIVACY_POLICY_SNAPSHOT, PRIVACY_POLICY_SNAPSHOT_VERSION } from "../utils/privacy-policy-snapshot";
import { getPrivacyUsage, resetPrivacyUsage } from "../utils/privacy-usage";
import { createHarness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";

async function settle(times = 2): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

describe("启动判定只读本地存储，同意前零网络", () => {
  let wxMock: WxMock;

  beforeEach(() => {
    clearApiCallRecords();
    resetPrivacyUsage();
    wxMock = installWxMock();
  });

  afterEach(() => {
    uninstallWxMock();
  });

  it("首次启动：读完本地存储即决策，不产生任何 transport 调用", async () => {
    const h = createHarness();
    const decision = await h.guard.boot(wxMock.surface);

    expect(decision).toEqual({ action: "consent-page", scene: "first_launch", reason: "first_launch" });
    expect(getApiCallRecords()).toEqual([]);
    expect(getPrivacyUsage().metadataReads).toBe(0);
  });

  it("旧版本本地同意记录直接判定 need_reconsent，不需要服务端返回 need_reconsent", async () => {
    const h = createHarness();
    writeStoredConsent(h.store, {
      consented: true,
      consentVersion: "2026.11.01",
      scene: "first_launch",
      agreedAt: "2026-11-01T00:00:00Z",
    });

    const decision = await h.guard.boot(wxMock.surface);

    expect(decision).toEqual({ action: "consent-page", scene: "version_update", reason: "need_reconsent" });
    expect(getApiCallRecords()).toEqual([]);
  });

  it("打包快照带来源版本与发布时间，授权页只读同一份快照", () => {
    expect(PRIVACY_POLICY_SNAPSHOT.srcVersion).toBe("privacy-policy-source-2026.12.01");
    expect(PRIVACY_POLICY_SNAPSHOT.releasedAt).toBe("2026-12-01T00:00:00+08:00");
    expect(PRIVACY_POLICY_SNAPSHOT.releasedAt).not.toBe(PRIVACY_POLICY_SNAPSHOT.version);
    expect(PRIVACY_POLICY_SNAPSHOT_VERSION).toBe(PRIVACY_POLICY_SNAPSHOT.version);
  });

  it("本地同意版本与打包快照一致时直接进首页，仍然零请求", async () => {
    const h = createHarness();
    writeStoredConsent(h.store, {
      consented: true,
      consentVersion: PRIVACY_POLICY_SNAPSHOT_VERSION,
      scene: "first_launch",
      agreedAt: "2026-12-01T00:00:00Z",
    });

    const decision = await h.guard.boot(wxMock.surface);

    expect(decision).toEqual({ action: "home", reason: "granted" });
    expect(getApiCallRecords()).toEqual([]);
    expect(h.guard.hasValidConsent()).toBe(true);
  });

  it("同意成功后先 POST 上报，再同步一次 consents/status", async () => {
    const h = createHarness();
    const result = await h.guard.submitAgreement("first_launch");
    await settle();

    expect(result.ok).toBe(true);
    const consents = getCallsByUrl(PRIVACY_API.consents);
    const status = getCallsByUrl(PRIVACY_API.consentStatus);
    expect(consents).toHaveLength(1);
    expect(status).toHaveLength(1);
    expect(consents[0].seq).toBeLessThan(status[0].seq);
    expect(getPrivacyUsage().consentPosts).toBe(1);
    expect(getPrivacyUsage().metadataReads).toBe(1);
  });

  it("同意后的状态同步失败只记日志，不影响本地同意结果", async () => {
    const logs: string[] = [];
    const api: PrivacyApiClient = {
      getPolicyCurrent: async () => {
        throw new Error("policy should not be called");
      },
      getConsentStatus: async () => {
        throw new Error("sync down");
      },
      submitConsent: async () => ({
        ok: true,
        consentId: "offline-receipt",
        action: "agree",
        scene: "first_launch",
        policyVersion: PRIVACY_POLICY_SNAPSHOT_VERSION,
        agreedAt: "2026-12-01T00:00:00Z",
      }),
    };
    const guard = new PrivacyGuard({
      api,
      store: createMemoryStore(),
      logger: { info: (m) => logs.push("info " + m), warn: (m) => logs.push("warn " + m) },
    });

    await expect(guard.submitAgreement("first_launch")).resolves.toMatchObject({ ok: true });
    await settle();

    expect(guard.hasValidConsent()).toBe(true);
    expect(logs.some((line) => line.indexOf("同意后同步服务端状态失败") >= 0)).toBe(true);
  });
});
