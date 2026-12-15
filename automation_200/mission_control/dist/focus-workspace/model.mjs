/** Device-local records. Deletes and copies change this document, not a picture of it. */

export const SCHEMA = "cf0.focus_workspace.v1";
export const HARD_DELETE_MS = 10_000;

export const COPYABLE = new Set([
  "note", "invoice", "quote", "task", "meeting", "bill", "report", "filing",
  "handoff", "backup", "research", "payable-summary", "routine",
]);

export function emptyDocument() {
  return {
    schema: SCHEMA,
    revision: 1,
    items: [],
    log: [],
    session: null,
    sessionHistory: [],
    honestCompletions: 0,
    threads: [],
    lifecycle: {},
    holds: {},
    memory: {},
    lockedSeed: {},
    clockMs: null,
    clockDetached: false,
    applied: {},
    proposals: [],
    observations: {},
    localSkills: [],
    activeRoom: "room-001",
    props: [],
    copyRecipes: [],
    seq: 1,
  };
}

export function validateDocument(doc) {
  if (!doc || typeof doc !== "object" || doc.schema !== SCHEMA) {
    return { ok: false, error: "Not a focus workspace document." };
  }
  if (!Array.isArray(doc.items) || !Array.isArray(doc.log)) {
    return { ok: false, error: "Document items or log are missing." };
  }
  return { ok: true, doc };
}

export function nextId(doc, prefix) {
  const n = doc.seq || 1;
  doc.seq = n + 1;
  return `${prefix}-${n.toString(36)}`;
}

export function addLog(doc, entry) {
  doc.log.push(entry);
  if (doc.log.length > 400) doc.log.splice(0, doc.log.length - 400);
}

export function activeItems(doc) {
  return doc.items.filter(item => item.status === "active");
}

export function latestActive(doc, { skipRoutine = true } = {}) {
  const active = activeItems(doc);
  if (!skipRoutine) return active[active.length - 1] || null;
  const work = active.filter(item => item.kind !== "routine" && item.kind !== "summary");
  return (work.length ? work : active)[ (work.length ? work : active).length - 1 ] || null;
}

export function findItem(doc, id) {
  return doc.items.find(item => item.id === id) || null;
}

export function softDelete(doc, id, now, { confirmed = false } = {}) {
  const item = findItem(doc, id);
  if (!item || item.status !== "active") return { ok: false, error: "That card is not in the active inbox." };
  if (item.issued && !confirmed) {
    return { ok: false, needsConfirm: true, error: "This invoice is marked issued. Confirm before deleting it." };
  }
  if (item.kind === "task" && item.column === "NOW" && doc.session && doc.session.taskTitle === item.title && !confirmed) {
    return { ok: false, needsConfirm: true, error: "That task is tied to the running focus session. Confirm before deleting it." };
  }
  item.status = "trashed";
  item.trashedAt = now;
  return { ok: true, item };
}

export function undoDelete(doc, id) {
  const item = findItem(doc, id);
  if (!item || item.status !== "trashed") return { ok: false, error: "Nothing to undo." };
  item.status = "active";
  item.trashedAt = null;
  return { ok: true, item };
}

export function sweepTrash(doc, now) {
  const before = doc.items.length;
  doc.items = doc.items.filter(item => item.status !== "trashed" || now - item.trashedAt < HARD_DELETE_MS);
  return before - doc.items.length;
}

export function uniqueCopyTitle(doc, title) {
  const base = String(title || "Untitled").replace(/ \(copy(?: \d+)?\)$/, "");
  let name = `${base} (copy)`;
  let n = 2;
  const titles = new Set(doc.items.map(item => item.title));
  while (titles.has(name)) {
    name = `${base} (copy ${n})`;
    n += 1;
  }
  return name;
}

export function duplicateItem(doc, id, now) {
  const src = findItem(doc, id);
  if (!src || src.status !== "active") return { ok: false, error: "Choose an active card to copy." };
  if (!COPYABLE.has(src.kind)) {
    return {
      ok: false,
      needsThread: true,
      error: `I don't have a copy rule for “${src.kind}”. The original was not changed. A note is open so the rule can be written down.`,
      source: src,
    };
  }
  const copy = {
    ...structuredClone(src),
    id: nextId(doc, "copy"),
    title: uniqueCopyTitle(doc, src.title),
    createdAt: new Date(now).toISOString(),
    status: "active",
    trashedAt: null,
    issued: false,
    copyOf: src.id,
    origin: "copy",
    blockId: null,
    paid: false,
    amountPaid: src.kind === "bill" ? 0 : src.amountPaid,
    column: src.kind === "task" ? "NEXT" : src.column,
  };
  delete copy.sessionHistory;
  delete copy.honest;
  doc.items.push(copy);
  return { ok: true, item: copy, source: src };
}

export function billsOf(doc) {
  return doc.items.filter(item => item.kind === "bill" && item.status !== "trashed");
}

export function ensureMemory(doc, agent) {
  const ns = agent.independence.memory_namespace;
  if (!doc.memory[ns]) {
    doc.memory[ns] = { namespace: ns, dayKey: null, requests: 0, events: [], quarantined: false };
  }
  return doc.memory[ns];
}

export function resetAgentMemory(doc, agent) {
  const ns = agent.independence.memory_namespace;
  doc.memory[ns] = { namespace: ns, dayKey: null, requests: 0, events: [], quarantined: false };
  doc.lifecycle[agent.id] = "stopped";
  doc.holds[agent.id] = true;
}
