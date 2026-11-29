// Browser or in-memory persistence for the focus workspace. No network.

import { createWorkspace, hydrate, reconcile, scanReminders, serialize } from "./core.mjs";

export function memoryStore(initial = null) {
  let value = initial;
  let available = true;
  return {
    get available() {
      return available;
    },
    set available(next) {
      available = next;
    },
    read() {
      if (!available) return null;
      return value;
    },
    write(text) {
      if (!available) throw new Error("storage-unavailable");
      value = String(text);
    },
  };
}

export function browserStore(storage, key) {
  let available = true;
  try {
    const probe = `${key}.probe`;
    storage.setItem(probe, "1");
    storage.removeItem(probe);
  } catch {
    available = false;
  }
  return {
    get available() {
      return available;
    },
    read() {
      if (!available) return null;
      try {
        return storage.getItem(key);
      } catch {
        available = false;
        return null;
      }
    },
    write(text) {
      if (!available) throw new Error("storage-unavailable");
      try {
        storage.setItem(key, String(text));
      } catch {
        available = false;
        throw new Error("storage-unavailable");
      }
    },
  };
}

export function loadState(store, now = Date.now(), ctx) {
  if (!store || store.available === false) {
    return { state: createWorkspace(now), source: "memory", error: "storage-unavailable" };
  }
  let raw = null;
  try {
    raw = store.read();
  } catch {
    return { state: createWorkspace(now), source: "memory", error: "storage-unavailable" };
  }
  if (raw == null || raw === "") {
    return { state: createWorkspace(now), source: "empty", error: null };
  }
  const parsed = hydrate(raw, now);
  if (!parsed.ok) return { state: parsed.state, source: "corrupt", error: "corrupt", raw };
  const reconciled = reconcile(parsed.state, now, ctx);
  const state = scanReminders(reconciled.state, now, ctx);
  return { state, source: "saved", error: null, event: reconciled.event };
}

export function saveState(store, state) {
  store.write(serialize(state));
}
