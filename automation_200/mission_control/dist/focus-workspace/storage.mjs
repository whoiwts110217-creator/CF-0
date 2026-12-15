/** Small settings live in localStorage. Records, memories, and screenshots live in IndexedDB. */

import { SCHEMA, emptyDocument, validateDocument } from "./model.mjs";

export const SETTINGS_KEY = "cf0.focus-workspace.v1";
export const DB_NAME = "cf0.focus_workspace.v1";
export const DB_VERSION = 1;

export function defaultSettings() {
  return {
    schema: SCHEMA,
    revision: 1,
    updatedAt: null,
    preferences: {
      speed: 1,
      seed: 1,
      calmMode: false,
      force2d: false,
      speechReplies: true,
      quality: "high",
      showRoutine: false,
      autoContinue: false,
      ambient: false,
      showFps: false,
      furniture: {},
    },
  };
}

function sanitizeFurniture(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [id, pose] of Object.entries(value)) {
    if (!/^[a-z0-9-]{1,40}$/i.test(id) || !pose || typeof pose !== "object") continue;
    const x = Number(pose.x);
    const z = Number(pose.z);
    const rot = Number(pose.rot);
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(rot)) continue;
    out[id] = { x: Math.max(-8, Math.min(8, x)), z: Math.max(-6, Math.min(6, z)), rot };
  }
  return out;
}

export function validateSettings(value) {
  if (!value || value.schema !== SCHEMA || !value.preferences) {
    return { ok: false, error: "Settings are not a focus workspace envelope." };
  }
  const prefs = value.preferences;
  const speed = [1, 10, 60].includes(prefs.speed) ? prefs.speed : 1;
  const seed = clampSeed(prefs.seed);
  return {
    ok: true,
    settings: {
      schema: SCHEMA,
      revision: 1,
      updatedAt: value.updatedAt || null,
      preferences: {
        speed,
        seed,
        calmMode: Boolean(prefs.calmMode),
        force2d: Boolean(prefs.force2d),
        speechReplies: prefs.speechReplies !== false,
        quality: ["low", "high", "cinematic"].includes(prefs.quality) ? prefs.quality : "high",
        showRoutine: Boolean(prefs.showRoutine),
        autoContinue: Boolean(prefs.autoContinue),
        ambient: Boolean(prefs.ambient),
        showFps: Boolean(prefs.showFps),
        furniture: sanitizeFurniture(prefs.furniture),
      },
    },
  };
}

export function readSettings(storage) {
  let raw = null;
  try {
    raw = storage.getItem(SETTINGS_KEY);
  } catch {
    return { ok: false, settings: defaultSettings(), warning: "Browser storage is blocked. Settings will not persist.", preserve: true };
  }
  if (!raw) return { ok: true, settings: defaultSettings(), warning: "" };
  try {
    const parsed = JSON.parse(raw);
    const check = validateSettings(parsed);
    if (!check.ok) {
      return {
        ok: false,
        settings: defaultSettings(),
        warning: "Saved settings were rejected and left in place. Using defaults for this session.",
        preserve: true,
        rejected: raw,
      };
    }
    return { ok: true, settings: check.settings, warning: "" };
  } catch {
    return {
      ok: false,
      settings: defaultSettings(),
      warning: "Saved settings could not be parsed and were left in place.",
      preserve: true,
      rejected: raw,
    };
  }
}

export function writeSettings(storage, settings) {
  const check = validateSettings(settings);
  if (!check.ok) return { ok: false, error: check.error };
  const envelope = { ...check.settings, updatedAt: new Date().toISOString() };
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(envelope));
    return { ok: true, settings: envelope };
  } catch (error) {
    const quota = String(error?.name || "").includes("Quota");
    return { ok: false, error: quota ? "Settings storage is full." : "Settings could not be saved." };
  }
}

export function createMemoryDriver() {
  const stores = { document: new Map(), memory: new Map(), threads: new Map() };
  return {
    async get(store, key) {
      return stores[store].has(key) ? structuredClone(stores[store].get(key)) : undefined;
    },
    async put(store, key, value) {
      stores[store].set(key, structuredClone(value));
    },
    async delete(store, key) {
      stores[store].delete(key);
    },
    async keys(store) {
      return [...stores[store].keys()];
    },
  };
}

export function createIdbDriver(factory = indexedDB) {
  let dbPromise = null;
  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = factory.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains("document")) db.createObjectStore("document");
          if (!db.objectStoreNames.contains("memory")) db.createObjectStore("memory");
          if (!db.objectStoreNames.contains("threads")) db.createObjectStore("threads");
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("IndexedDB failed to open."));
      });
    }
    return dbPromise;
  }
  function run(store, mode, fn) {
    return open().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const result = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed."));
    }));
  }
  return {
    async get(store, key) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const request = tx.objectStore(store).get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    },
    async put(store, key, value) {
      await run(store, "readwrite", objectStore => objectStore.put(value, key));
    },
    async delete(store, key) {
      await run(store, "readwrite", objectStore => objectStore.delete(key));
    },
    async keys(store) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const request = tx.objectStore(store).getAllKeys();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      });
    },
  };
}

export async function loadDocument(driver) {
  const main = await driver.get("document", "main");
  const base = main && validateDocument(main).ok ? { ...emptyDocument(), ...main } : emptyDocument();
  base.memory = {};
  for (const key of await driver.keys("memory")) {
    base.memory[key] = await driver.get("memory", key);
  }
  base.threads = [];
  for (const key of await driver.keys("threads")) {
    const thread = await driver.get("threads", key);
    if (thread) base.threads.push(thread);
  }
  return base;
}

export async function saveDocument(driver, doc) {
  const check = validateDocument(doc);
  if (!check.ok) throw new Error(check.error);
  const memory = doc.memory || {};
  const threads = doc.threads || [];
  const rest = { ...doc, memory: undefined, threads: undefined };
  delete rest.memory;
  delete rest.threads;
  await driver.put("document", "main", rest);
  const memKeys = new Set(await driver.keys("memory"));
  for (const [ns, value] of Object.entries(memory)) {
    await driver.put("memory", ns, value);
    memKeys.delete(ns);
  }
  for (const stale of memKeys) await driver.delete("memory", stale);
  const threadKeys = new Set(await driver.keys("threads"));
  for (const thread of threads) {
    await driver.put("threads", thread.id, thread);
    threadKeys.delete(thread.id);
  }
  for (const stale of threadKeys) await driver.delete("threads", stale);
}

export function exportPayload(doc, { includeImages = false } = {}) {
  const copy = structuredClone(doc);
  copy.threads = (copy.threads || []).map(thread => {
    if (includeImages) return thread;
    return { ...thread, image: null, imageOmitted: Boolean(thread.image) };
  });
  return copy;
}

function clampSeed(seed) {
  const n = Number(seed);
  if (!Number.isInteger(n) || n < 1 || n > 999999) return 1;
  return n;
}
