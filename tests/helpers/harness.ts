import { createMockState, createMockTransport, type MockPrivacyState } from '../../api/privacy-mock';
import { createPrivacyApiClient } from '../../api/privacy-client';
import { createMemoryStore, type KeyValueStore } from '../../utils/consent-store';
import { PrivacyDialogBus } from '../../utils/privacy-dialog-bus';
import { PrivacyGuard, type GuardLogger, type GuardTimers } from '../../utils/privacy-guard';

export interface Harness {
  guard: PrivacyGuard;
  store: KeyValueStore;
  bus: PrivacyDialogBus;
  state: MockPrivacyState;
  logs: string[];
}

export function createHarness(options?: { nativeConfirmDelayMs?: number; timers?: GuardTimers }): Harness {
  const state = createMockState();
  const api = createPrivacyApiClient(createMockTransport(state));
  const store = createMemoryStore();
  const bus = new PrivacyDialogBus();
  const logs: string[] = [];
  const logger: GuardLogger = {
    info: (m) => logs.push('info ' + m),
    warn: (m) => logs.push('warn ' + m),
  };
  const guard = new PrivacyGuard({
    api,
    store,
    logger,
    dialogBus: bus,
    nativeConfirmDelayMs: options ? options.nativeConfirmDelayMs : undefined,
    timers: options ? options.timers : undefined,
  });
  return { guard, store, bus, state, logs };
}
