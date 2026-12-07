export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const CONSENT_STORAGE_KEY = 'clawhunt_privacy_consent_v1';

export interface StoredConsent {
  consented: boolean;
  consentVersion: string | null;
  scene: string;
  agreedAt: string;
}

export function createMemoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    get: (key) => (map.has(key) ? (map.get(key) as string) : null),
    set: (key, value) => { map.set(key, value); },
    remove: (key) => { map.delete(key); },
  };
}

export function createWxStore(): KeyValueStore {
  return {
    get: (key) => {
      try {
        const v = wx.getStorageSync(key);
        return v === '' || v === undefined || v === null ? null : String(v);
      } catch (e) {
        return null;
      }
    },
    set: (key, value) => {
      try { wx.setStorageSync(key, value); } catch (e) { /* 存储失败不阻断授权流程 */ }
    },
    remove: (key) => {
      try { wx.removeStorageSync(key); } catch (e) { /* 忽略 */ }
    },
  };
}

export function readStoredConsent(store: KeyValueStore): StoredConsent | null {
  const raw = store.get(CONSENT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredConsent;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

export function writeStoredConsent(store: KeyValueStore, consent: StoredConsent): void {
  store.set(CONSENT_STORAGE_KEY, JSON.stringify(consent));
}

export function clearStoredConsent(store: KeyValueStore): void {
  store.remove(CONSENT_STORAGE_KEY);
}