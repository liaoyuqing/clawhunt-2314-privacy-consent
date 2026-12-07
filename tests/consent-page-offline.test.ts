import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearApiCallRecords, getApiCallRecords, getCallsByUrl, PRIVACY_API } from "../api/privacy-transport";
import { PRIVACY_POLICY_SNAPSHOT, PRIVACY_POLICY_SNAPSHOT_VERSION } from "../utils/privacy-policy-snapshot";
import { resetPrivacyUsage } from "../utils/privacy-usage";
import { createHarness, type Harness } from "./helpers/harness";
import { installWxMock, uninstallWxMock, type WxMock } from "./helpers/wx-mock";
import {
  installPageRecorder,
  instantiatePage,
  type PageConfig,
  type PageInstance,
} from "./helpers/page-harness";
import type { PrivacyService } from "../services/privacy-service";

/** 让出若干轮微任务 + 一个宏任务，等 onLoad / 同意后的异步刷新落定。 */
async function settle(times = 3): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

describe("授权页同意前零网络请求：只读打包快照", () => {
  let wxMock: WxMock;
  let h: Harness;
  let setPrivacyService: (s: PrivacyService | null) => void;
  let consentConfig: PageConfig;
  let fullConfig: PageConfig;

  beforeAll(async () => {
    const captured = installPageRecorder();
    await import("../pages/privacy/consent/index");
    await import("../pages/privacy/full/index");
    setPrivacyService = (await import("../services/privacy-service")).setPrivacyService;
    consentConfig = captured[0];
    fullConfig = captured[1];
  });

  beforeEach(() => {
    clearApiCallRecords();
    resetPrivacyUsage();
    wxMock = installWxMock({ needAuthorization: false });
    h = createHarness();
    h.guard.install(wxMock.surface);
    setPrivacyService({
      guard: h.guard,
      mockState: h.state,
      logger: { info: () => undefined, warn: () => undefined },
      privacyMode: "fallback",
      decision: null,
      bootPromise: Promise.resolve(null),
    });
  });

  afterEach(() => {
    uninstallWxMock();
    setPrivacyService(null);
  });

  function newPage(config: PageConfig): PageInstance {
    return instantiatePage(config);
  }

  it("授权页 onLoad 不产生任何 transport 调用，摘要/版本/变更点来自本地快照", async () => {
    const page = newPage(consentConfig);
    page.onLoad({});
    await settle();

    expect(getApiCallRecords()).toEqual([]);
    expect(wxMock.surface.request).toBeTypeOf("function");
    const policy = page.data.policy as { version: string; summary: string; title: string };
    expect(policy.version).toBe(PRIVACY_POLICY_SNAPSHOT_VERSION);
    expect(policy.summary).toBe(PRIVACY_POLICY_SNAPSHOT.summary);
    expect(policy.title).toBe(PRIVACY_POLICY_SNAPSHOT.title);
    expect(page.data.changeSummary).toEqual(PRIVACY_POLICY_SNAPSHOT.changeSummary);
    expect((page.data.changeSummary as string[]).length).toBe(3);
  });

  it("站内全文页 onLoad 同样零请求，全文来自同一份打包快照", async () => {
    const page = newPage(fullConfig);
    page.onLoad();
    await settle();

    expect(getApiCallRecords()).toEqual([]);
    const policy = page.data.policy as { title: string; fullText: string };
    expect(policy.title).toBe(PRIVACY_POLICY_SNAPSHOT.title);
    expect(policy.fullText).toBe(PRIVACY_POLICY_SNAPSHOT.fullText);
    expect(policy.fullText).toContain("一、我们收集的信息");
  });

  it("同意成功后才刷新远端指引：consents 上报在 policy 读取之前", async () => {
    const page = newPage(consentConfig);
    page.onLoad({});
    await settle();
    expect(getApiCallRecords()).toEqual([]);

    await page.onAgreeTap();
    await settle();

    const consents = getCallsByUrl(PRIVACY_API.consents);
    const statusCalls = getCallsByUrl(PRIVACY_API.consentStatus);
    const policyCalls = getCallsByUrl(PRIVACY_API.policyCurrent);
    expect(consents).toHaveLength(1);
    expect(statusCalls).toHaveLength(1);
    expect(policyCalls).toHaveLength(1);
    // 顺序断言：同意上报先发生，远端指引刷新在其后。
    expect(consents[0].seq).toBeLessThan(policyCalls[0].seq);
    // 服务端同意状态只在同意成功之后同步，且同步发生在上报之后。
    expect(consents[0].seq).toBeLessThan(statusCalls[0].seq);
    expect(page.data.settled).toBe(true);
    expect(page.data.agreed).toBe(true);
  });
});
