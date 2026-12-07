import { describe, expect, it } from "vitest";
import { clearStoredConsent, CONSENT_STORAGE_KEY, createMemoryStore, readStoredConsent, writeStoredConsent } from "../utils/consent-store";

describe("同意状态本地存储", () => {
  it("写入后可读回一致状态", () => {
    const store = createMemoryStore();
    writeStoredConsent(store, {
      consented: true,
      consentVersion: "2026.12.01",
      scene: "first_launch",
      agreedAt: "2026-12-07T01:00:00Z",
    });
    const stored = readStoredConsent(store);
    expect(stored && stored.consented).toBe(true);
    expect(stored && stored.consentVersion).toBe("2026.12.01");
  });

  it("清除后读回为空", () => {
    const store = createMemoryStore();
    writeStoredConsent(store, {
      consented: true,
      consentVersion: "v1",
      scene: "first_launch",
      agreedAt: "2026-12-07T01:00:00Z",
    });
    clearStoredConsent(store);
    expect(store.get(CONSENT_STORAGE_KEY)).toBeNull();
    expect(readStoredConsent(store)).toBeNull();
  });

  it("损坏的存储内容不会导致崩溃", () => {
    const store = createMemoryStore();
    store.set(CONSENT_STORAGE_KEY, "{not-valid-json");
    expect(readStoredConsent(store)).toBeNull();
  });
});