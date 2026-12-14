import { vi } from 'vitest';

type Listener = (...args: any[]) => unknown;

function event() {
  const listeners = new Set<Listener>();
  return {
    addListener: (l: Listener) => { listeners.add(l); },
    removeListener: (l: Listener) => { listeners.delete(l); },
    hasListener: (l: Listener) => listeners.has(l),
    emit: (...args: unknown[]) => { for (const l of [...listeners]) l(...args); },
    forEachListener: (fn: (l: Listener) => void) => { for (const l of [...listeners]) fn(l); },
  };
}

function area(areaName: string, onAnyChanged: ReturnType<typeof event>, failNext: { message: string | null }) {
  const data: Record<string, unknown> = {};
  const onChanged = event();
  const notify = (changes: Record<string, chrome.storage.StorageChange>) => {
    if (Object.keys(changes).length === 0) return;
    onChanged.emit(changes);
    onAnyChanged.emit(changes, areaName);
  };
  return {
    data,
    onChanged,
    async get(keys?: string | string[] | Record<string, unknown> | null) {
      if (keys == null) return structuredClone(data);
      const wanted = typeof keys === 'string' ? [keys]
        : Array.isArray(keys) ? keys : Object.keys(keys);
      const defaults = typeof keys === 'object' && !Array.isArray(keys) ? keys : {};
      const out: Record<string, unknown> = {};
      for (const k of wanted) {
        if (k in data) out[k] = structuredClone(data[k]);
        else if (k in defaults) out[k] = (defaults as Record<string, unknown>)[k];
      }
      return out;
    },
    async set(items: Record<string, unknown>) {
      if (failNext.message !== null) {
        const message = failNext.message;
        failNext.message = null;
        throw new Error(message);
      }
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      notify(changes);
    },
    async remove(keys: string | string[]) {
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        if (k in data) { changes[k] = { oldValue: data[k] }; delete data[k]; }
      }
      notify(changes);
    },
  };
}

export interface ChromeFake {
  chrome: typeof chrome;
  local: Record<string, unknown>;
  sync: Record<string, unknown>;
  /** The next storage.sync.set rejects once with this message. */
  failNextSyncSet(message: string): void;
  /** Fires chrome.alarms.onAlarm. */
  emitAlarm(name: string): void;
  /**
   * Delivers a message to the onMessage listeners. Resolves with what a listener
   * passes to sendResponse, or undefined if no listener returned true.
   */
  emitMessage(message: unknown, sender?: { id?: string }): Promise<unknown>;
  emitStartup(): void;
  emitInstalled(): void;
}

export function installChromeFake(): ChromeFake {
  const onStorageChanged = event();
  const failSync = { message: null as string | null };
  const failNever = { message: null as string | null };
  const local = area('local', onStorageChanged, failNever);
  const sync = area('sync', onStorageChanged, failSync);
  const alarms = new Map<string, chrome.alarms.Alarm>();

  const runtimeId = 'fake-extension-id';
  const onMessage = event();
  const emitMessage = (message: unknown, sender: { id?: string } = { id: runtimeId }) =>
    new Promise<unknown>((resolve) => {
      let async = false;
      onMessage.forEachListener((l) => {
        if (l(message, sender, resolve) === true) async = true;
      });
      if (!async) resolve(undefined);
    });
  const onAlarm = event();
  const onStartup = event();
  const onInstalled = event();

  const fake = {
    storage: { local, sync, onChanged: onStorageChanged },
    alarms: {
      create: vi.fn(async (name: string, info: chrome.alarms.AlarmCreateInfo) => {
        alarms.set(name, { name, scheduledTime: Date.now(), periodInMinutes: info.periodInMinutes } as chrome.alarms.Alarm);
      }),
      get: vi.fn(async (name: string) => alarms.get(name)),
      onAlarm,
    },
    identity: {
      getRedirectURL: vi.fn((path = '') => `https://fakeextensionid.chromiumapp.org/${path}`),
      launchWebAuthFlow: vi.fn(),
    },
    tabs: { query: vi.fn(async () => [] as chrome.tabs.Tab[]) },
    runtime: {
      id: runtimeId,
      sendMessage: vi.fn((message: unknown) => emitMessage(message)),
      onMessage,
      onStartup,
      onInstalled,
    },
  };
  (globalThis as unknown as { chrome: unknown }).chrome = fake;
  return {
    chrome: fake as unknown as typeof chrome,
    local: local.data,
    sync: sync.data,
    failNextSyncSet: (message: string) => { failSync.message = message; },
    emitAlarm: (name: string) => onAlarm.emit({ name }),
    emitMessage,
    emitStartup: () => onStartup.emit(),
    emitInstalled: () => onInstalled.emit(),
  };
}
