/** Office day runner. Schedule cards, voice interrupts, and records share one document. */

import { DAY_MS, MAX_CATCHUP_MS, MINUTE_MS, clampSpeed, dayKeyFromDate, formatClock, lightingForMinute, minuteOfDay, startOfLocalDay } from "./clock.mjs";
import { emptyQuoteInputs, quoteFromInputs } from "./quote.mjs";
import { addInvoiceLine, advanceWork, argueFeedback, dailySummary, ensureDraftInvoice, ensurePayablesSummary, ensureQuote, noteQuoteStep, observeCommand, openMeetingStep, proposeFeedback, reviewProposal, setInvoiceFields } from "./records.mjs";
import { blockAt, buildDayPlan, insertInterrupt, isOnDuty } from "./schedule.mjs";
import { indexUtterances, routeCommand } from "./router.mjs";
import {
  activeItems, addLog, billsOf, duplicateItem, emptyDocument, ensureMemory, latestActive,
  nextId, resetAgentMemory, softDelete, sweepTrash, undoDelete,
} from "./model.mjs";
import { cancelFocus, elapsedMs, endAt, finishFocus, pauseFocus, resumeFocus, startFocus } from "./timer.mjs";

const STATION_LABEL = {
  desk: "desk", inbox: "inbox", whiteboard: "whiteboard", phone: "phone",
  copier: "photocopier", trash: "trash can", filing: "filing cabinet",
  fridge: "fridge", microwave: "microwave", entrance: "door", feedback: "feedback box",
};

export function createOffice({
  agents,
  library,
  utterances = [],
  skills = [],
  doc = null,
  now,
  seed = 1,
  speed = 1,
  motionMs = 5700,
}) {
  const state = {
    agents: agents.map((agent, index) => ({ ...agent, index })),
    library,
    skills,
    indexed: indexUtterances(utterances),
    doc: doc ? structuredClone({ ...emptyDocument(), ...doc, items: doc.items || [], log: doc.log || [] }) : emptyDocument(),
    seed,
    speed: clampSpeed(speed),
    motionMs,
    autoContinue: false,
    wall: now,
    sim: now,
    jobs: {},
    selectedId: null,
    plan: null,
  };
  if (!state.doc.memory) state.doc.memory = {};
  if (!state.doc.lockedSeed) state.doc.lockedSeed = {};
  if (!state.doc.holds) state.doc.holds = {};
  if (!state.doc.lifecycle) state.doc.lifecycle = {};
  if (!state.doc.applied) state.doc.applied = {};
  if (!state.doc.proposals) state.doc.proposals = [];
  if (!state.doc.observations) state.doc.observations = {};
  if (!state.doc.localSkills) state.doc.localSkills = [];
  if (!state.doc.activeRoom) state.doc.activeRoom = state.agents[0]?.roomId || "room-001";
  if (!Array.isArray(state.doc.props)) state.doc.props = [];
  if (!Array.isArray(state.doc.copyRecipes)) state.doc.copyRecipes = [];
  for (const agent of state.agents) {
    if (state.doc.holds[agent.id]) state.doc.lifecycle[agent.id] = "stopped";
    else if (!state.doc.lifecycle[agent.id]) state.doc.lifecycle[agent.id] = "running";
    ensureMemory(state.doc, agent);
  }
  if (state.doc.clockDetached && Number.isFinite(state.doc.clockMs)) state.sim = state.doc.clockMs;
  const opened = new Date(state.sim);
  state.plan = buildDayPlan({
    agents: state.agents,
    library,
    dayKey: dayKeyFromDate(opened),
    seed: seedFor(state, dayKeyFromDate(opened)),
  });
  advance(state, startOfLocalDay(opened), state.sim);

  return {
    tick(wallNow) { return tick(state, wallNow); },
    command(text, wallNow) { return command(state, text, wallNow ?? state.wall); },
    scrubToMinute(minute) { scrub(state, minute); },
    setSpeed(next) { state.speed = clampSpeed(next); if (state.speed !== 1) state.doc.clockDetached = true; },
    syncNow(wallNow) { syncNow(state, wallNow); },
    replayToday(nextSeed) { replayToday(state, nextSeed); },
    select(id) { state.selectedId = id; },
    selectedId() { return state.selectedId; },
    trash(id, wallNow, confirmed = false) { return trash(state, id, wallNow ?? state.wall, confirmed); },
    undo(id) { return undo(state, id); },
    copy(id, wallNow) { return copy(state, id, wallNow ?? state.wall); },
    setLifecycle(id, next) { setLifecycle(state, id, next); },
    resetAgent(id) { resetOne(state, id); },
    addBill(input, wallNow) { return addBill(state, input, wallNow ?? state.wall); },
    file(id, folder, station) { return fileItem(state, id, folder, station); },
    startBreak(minutes, wallNow) { return startBreak(state, minutes, wallNow ?? state.wall); },
    setAutoContinue(on) { state.autoContinue = Boolean(on); },
    loadedAgents() { return state.agents.length; },
    updateQuote(id, inputs) { return updateQuote(state, id, inputs); },
    addThread(thread) {
      thread.proposal = thread.proposal || proposeFeedback(thread.revisions?.[0]?.text || "");
      thread.revisions = thread.revisions || [];
      if (thread.proposal) thread.revisions.push({ at: thread.createdAt, text: thread.proposal, source: "local", role: "agent" });
      state.doc.threads.push(thread);
      return thread;
    },
    argueThread(id, text, nowIso) {
      const thread = state.doc.threads.find(item => item.id === id);
      if (!thread) return { accepted: false, reply: "That feedback thread is not on this device." };
      return argueFeedback(thread, text, nowIso);
    },
    editInvoice(id, patch) {
      const invoice = state.doc.items.find(item => item.id === id && item.kind === "invoice");
      if (!invoice || invoice.issued) return null;
      return setInvoiceFields(invoice, patch);
    },
    markIssued(id) {
      const invoice = state.doc.items.find(item => item.id === id && item.kind === "invoice");
      if (!invoice) return null;
      invoice.issued = true;
      return setInvoiceFields(invoice, {});
    },
    review(id, decision) { return reviewProposal(state.doc, id, decision); },
    setActiveRoom(roomId) { state.doc.activeRoom = roomId; },
    adoptRoom(room) { return adoptRoom(state, room); },
    resolveThread(id) {
      const thread = state.doc.threads.find(item => item.id === id);
      if (thread) thread.status = "resolved";
      return thread || null;
    },
    deleteThread(id) {
      state.doc.threads = state.doc.threads.filter(item => item.id !== id);
    },
    view() { return view(state); },
    document() { return state.doc; },
    plan() { return state.plan; },
    simTime() { return state.sim; },
  };
}

function tick(state, wallNow) {
  const dt = wallNow - state.wall;
  state.wall = wallNow;
  const events = [];
  if (Number.isFinite(dt) && dt > 0) {
    let advanceMs = dt * state.speed;
    if (advanceMs > MAX_CATCHUP_MS) {
      advanceMs = MAX_CATCHUP_MS;
      events.push(log(state, null, "Fast-forward paused after 48 simulated hours.", "system"));
    }
    const from = state.sim;
    const to = from + advanceMs;
    events.push(...advance(state, from, to));
    state.sim = to;
    state.doc.clockMs = to;
  }
  events.push(...finishJobs(state, wallNow));
  const sessionNote = reconcileSession(state, wallNow);
  if (sessionNote) events.push(sessionNote);
  const removed = sweepTrash(state.doc, wallNow);
  if (removed) events.push(log(state, null, `Hard-deleted ${removed} card${removed === 1 ? "" : "s"} after the undo window.`, "trash"));
  return events.filter(Boolean);
}

function command(state, text, wallNow) {
  const minute = minuteOfDay(new Date(state.sim));
  const dayKey = dayKeyFromDate(new Date(state.sim));
  const routed = routeCommand(text, {
    utterances: null,
    indexed: state.indexed,
    skills: state.skills,
    agents: state.agents,
    minute,
    lifecycle: state.doc.lifecycle,
    holds: state.doc.holds,
    memory: state.doc.memory,
    llmConfigured: false,
  });
  if (!routed.ok || !routed.agent) {
    const reason = routed.reason || "No agent could take that.";
    log(state, routed.agent, reason, "voice");
    return { ...routed, ok: false, message: reason };
  }
  const agent = routed.agent;
  const mem = ensureMemory(state.doc, agent);
  if (mem.dayKey !== dayKey) {
    mem.dayKey = dayKey;
    mem.requests = 0;
  }
  const cap = agent.independence?.budget?.daily_request_limit ?? 200;
  if (mem.requests >= cap) {
    state.doc.lifecycle[agent.id] = "paused";
    const message = `${agent.name} hit the daily request cap and is paused. Other agents were not stopped.`;
    log(state, agent, message, "voice");
    return { ok: false, message, agent, action: routed.action };
  }
  mem.requests += 1;
  mem.events.push({ at: dayKey, text: routed.query, action: routed.action });
  observeCommand(state.doc, routed.action);
  if (mem.events.length > 200) mem.events.splice(0, mem.events.length - 200);
  const blocks = state.plan.plans[agent.id]?.blocks || [];
  if (state.plan.plans[agent.id]) {
    state.plan.plans[agent.id].blocks = insertInterrupt(blocks, {
      atMinute: minute,
      durationMin: 8,
      station: routed.station,
      title: routed.query,
      action: routed.action,
    });
  }
  if (state.doc.lifecycle[agent.id] === "stopped") state.doc.lifecycle[agent.id] = "running";
  if (state.motionMs <= 0) return applyRouted(state, routed, wallNow);
  state.jobs[agent.id] = { routed, doneAt: wallNow + state.motionMs };
  const message = `${agent.name} is heading to the ${STATION_LABEL[routed.station] || routed.station} to ${verb(routed.action)}.`;
  log(state, agent, message, "voice");
  return { ok: true, pending: true, message, agent, action: routed.action, utterance: routed.utterance };
}

function finishJobs(state, wallNow) {
  const events = [];
  for (const [id, job] of Object.entries(state.jobs)) {
    if (wallNow < job.doneAt) continue;
    delete state.jobs[id];
    const applied = applyRouted(state, job.routed, wallNow);
    events.push({ id: "job", text: applied.message, origin: "voice" });
  }
  return events;
}

function applyRouted(state, routed, wallNow) {
  const agent = routed.agent;
  const dayKey = dayKeyFromDate(new Date(state.sim));
  let message = "";
  try {
    message = perform(state, routed, wallNow, dayKey);
  } catch (error) {
    state.doc.lifecycle[agent.id] = "quarantined";
    ensureMemory(state.doc, agent).quarantined = true;
    message = `${agent.name} was quarantined: ${String(error.message || error).slice(0, 160)}. Other agents kept working.`;
  }
  log(state, agent, message, "voice");
  return { ok: true, pending: false, message, agent, action: routed.action, utterance: routed.utterance };
}

function perform(state, routed, wallNow, dayKey) {
  const { action, params, agent } = routed;
  const doc = state.doc;
  if (action === "timer.start") {
    const started = startFocus(doc.session, { now: wallNow, minutes: params.minutes || 25, taskTitle: params.taskTitle || "" });
    if (started.error) return started.error;
    doc.session = started.session;
    return `${agent.name} started a ${params.minutes || 25} minute focus. The end time is a real timestamp. Pausing will not count.`;
  }
  if (action === "timer.pause") {
    const paused = pauseFocus(doc.session, wallNow);
    if (paused.error) return paused.error;
    doc.session = paused.session;
    return `${agent.name} paused the focus. Elapsed focus time is ${Math.round(elapsedMs(doc.session, wallNow) / 1000)} seconds.`;
  }
  if (action === "timer.resume") {
    const resumed = resumeFocus(doc.session, wallNow);
    if (resumed.error) return resumed.error;
    doc.session = resumed.session;
    return `${agent.name} resumed the focus.`;
  }
  if (action === "timer.reset" || action === "timer.cancel") {
    const cancelled = cancelFocus(doc.session, wallNow);
    if (cancelled.error) return cancelled.error;
    doc.session = null;
    if (cancelled.record) doc.sessionHistory.push(cancelled.record);
    return `${agent.name} cancelled the focus. It was not counted.`;
  }
  if (action === "invoice.create") return createInvoice(state, agent, dayKey);
  if (action === "quote.draft") return createOrUpdateQuote(state, agent, dayKey, params);
  if (action === "payables.review") return payablesCard(state, agent, dayKey);
  if (action === "meeting.prep") return meetingCard(state, agent, dayKey);
  if (action === "task.create") return taskCard(state, agent, dayKey, params.taskTitle || "Follow up");
  if (action === "trash.drop") return dropTrash(state, wallNow);
  if (action === "trash.undo") return undoLatest(state);
  if (action === "copy.place") return copyLatest(state, wallNow);
  if (action === "backup.note") {
    pushItem(state, agent, dayKey, {
      kind: "backup",
      title: "Local backup checklist",
      body: "Export downloads the workspace JSON to this computer. Nothing was uploaded. Screenshots stay out unless you include them.",
    });
    return `${agent.name} left a backup checklist. Press Export when you want the file.`;
  }
  if (action === "status.office") return statusLine(state);
  if (action === "inbox.check") return inboxLine(state, agent, dayKey);
  if (action === "samples.keep_out") return "Sample rows stay out of the live totals. Nothing was loaded.";
  pushItem(state, agent, dayKey, {
    kind: "note",
    title: "Heard",
    body: `Saved the request “${routed.query}”. It was not turned into a completed business record.`,
  });
  return `${agent.name} saved that as a note. No completed business record was invented.`;
}

function createInvoice(state, agent, dayKey) {
  const roomId = agent.roomId || "room-001";
  const existed = state.doc.items.some(item => item.kind === "invoice" && item.status === "active" && !item.issued && item.dayKey === dayKey && item.roomId === roomId);
  const invoice = ensureDraftInvoice(state.doc, agent, dayKey, existed ? "schedule" : "voice");
  if (!existed) invoice.origin = "voice";
  addInvoiceLine(invoice, "Owner request — amount blank");
  return `${agent.name} drafted ${invoice.fields.number}. Total ${invoice.total}. It is not issued and it was not emailed.`;
}

function createOrUpdateQuote(state, agent, dayKey, params) {
  let quote = [...state.doc.items].reverse().find(item => item.kind === "quote" && item.status === "active");
  if (!quote) {
    quote = pushItem(state, agent, dayKey, {
      kind: "quote",
      title: "Empty quote shell",
      body: "No sample numbers.",
      inputs: emptyQuoteInputs(),
      result: quoteFromInputs({}),
    });
  }
  quote.inputs = { ...emptyQuoteInputs(), ...quote.inputs };
  for (const key of ["piecesNeeded", "usableLength", "pieceLength", "markupPct", "laborHours"]) {
    if (params[key] != null) quote.inputs[key] = params[key];
  }
  quote.result = quoteFromInputs(quote.inputs);
  quote.body = quote.result.note || quote.body;
  if (quote.result.ok && quote.result.material != null) {
    quote.body = `${quote.result.note} Material ${quote.result.material}. Pieces per stock ${quote.result.piecesPerStock}. Stock units ${quote.result.stockUnits}. Pieces until the next bar ${quote.result.piecesUntilNextBar}.`;
  }
  if (!quote.result.ok) quote.body = quote.result.errors.join(" ");
  return `${agent.name} updated the quote shell. ${quote.body}`;
}

function payablesCard(state, agent, dayKey) {
  const summary = summarizeBills(billsOf(state.doc), dayKey);
  const title = summary.empty ? "Payables ledger is empty" : `Payables unpaid ${summary.unpaid}`;
  const body = `${summary.note} Unpaid ${summary.unpaid}. Float-gap exposure ${summary.floatGapExposure}. Due soon ${summary.dueSoon}.`;
  pushItem(state, agent, dayKey, { kind: "payable-summary", title, body, summary });
  return `${agent.name} read the ledger. ${body}`;
}

function meetingCard(state, agent, dayKey) {
  const result = openMeetingStep(state.doc, agent, dayKey, "Owner asked for meeting prep");
  return `${agent.name} opened meeting prep. ${result.text}`;
}

function taskCard(state, agent, dayKey, title) {
  pushItem(state, agent, dayKey, {
    kind: "task",
    title,
    body: "On the work board in NEXT. Not done.",
    column: "NEXT",
  });
  return `${agent.name} added “${title}” to NEXT.`;
}

function dropTrash(state, wallNow) {
  const id = state.selectedId || latestActive(state.doc)?.id;
  if (!id) return "The inbox has no active card to delete.";
  const result = softDelete(state.doc, id, wallNow);
  if (result.needsConfirm) return result.error;
  if (!result.ok) return result.error;
  state.selectedId = null;
  return `Moved “${result.item.title}” to the trash. Undo is open for 10 seconds, then it is gone.`;
}

function undoLatest(state) {
  const trashed = [...state.doc.items].reverse().find(item => item.status === "trashed");
  if (!trashed) return "There is no deleted card to undo.";
  undoDelete(state.doc, trashed.id);
  return `Restored “${trashed.title}”.`;
}

function copyLatest(state, wallNow) {
  const id = state.selectedId || latestActive(state.doc)?.id;
  if (!id) return "There is no active card to copy.";
  const result = duplicateItem(state.doc, id, wallNow);
  if (result.needsThread) {
    state.doc.threads.push({
      id: nextId(state.doc, "thread"),
      spot: { name: "copier", x: 5.55, y: 0.9, z: 4.35 },
      highlight: null,
      image: null,
      captureNote: "Copy rule missing.",
      revisions: [{ at: new Date(wallNow).toISOString(), text: result.error, source: "system" }],
      status: "open",
      createdAt: new Date(wallNow).toISOString(),
    });
    return result.error;
  }
  if (!result.ok) return result.error;
  return `Copied “${result.source.title}” to “${result.item.title}”. The original still has id ${result.source.id}.`;
}

function inboxLine(state, agent, dayKey) {
  const counts = countKinds(activeItems(state.doc));
  const body = Object.entries(counts).map(([kind, n]) => `${kind}: ${n}`).join(", ") || "No active cards.";
  pushItem(state, agent, dayKey, { kind: "note", title: "Inbox check", body });
  return `${agent.name} checked the local inbox. ${body}`;
}

function statusLine(state) {
  const snap = view(state);
  const on = snap.agents.filter(agent => agent.onDuty);
  if (!on.length) return "Nobody is on duty at this minute.";
  return `On duty: ${on.map(agent => `${agent.name} (${agent.task})`).join("; ")}.`;
}

function pushItem(state, agent, dayKey, fields) {
  const item = {
    id: nextId(state.doc, fields.kind || "card"),
    status: "active",
    createdAt: new Date(state.sim).toISOString(),
    dayKey,
    agentId: agent?.id || null,
    agentName: agent?.name || "Office",
    origin: "voice",
    blockId: null,
    sample: false,
    issued: false,
    trashedAt: null,
    ...fields,
  };
  state.doc.items.push(item);
  return item;
}

function trash(state, id, wallNow, confirmed) {
  const result = softDelete(state.doc, id, wallNow, { confirmed });
  if (result.ok) log(state, null, `Trashed “${result.item.title}”.`, "trash");
  return result;
}

function undo(state, id) {
  const result = undoDelete(state.doc, id);
  if (result.ok) log(state, null, `Undid delete of “${result.item.title}”.`, "trash");
  return result;
}

function copy(state, id, wallNow) {
  const result = duplicateItem(state.doc, id, wallNow);
  if (result.ok) log(state, null, `Photocopied “${result.source.title}” as “${result.item.title}”.`, "copy");
  if (result.needsThread) {
    state.doc.threads.push({
      id: nextId(state.doc, "thread"),
      spot: { name: "copier", x: 5.55, y: 0.9, z: 4.35 },
      highlight: null,
      image: null,
      captureNote: "Unknown copy type.",
      revisions: [{ at: new Date(wallNow).toISOString(), text: result.error, source: "system" }],
      status: "open",
      createdAt: new Date(wallNow).toISOString(),
    });
  }
  return result;
}

function fileItem(state, id, folder, station) {
  const item = state.doc.items.find(row => row.id === id && row.status === "active");
  if (!item) return { ok: false, error: "That card is not in the active inbox." };
  item.folder = folder || "Working Documents";
  item.placed = {
    station: station || "filing",
    folder: item.folder,
    at: new Date(state.wall).toISOString(),
  };
  log(state, null, `Filed “${item.title}” under ${item.folder}.`, "filing");
  return { ok: true, item };
}

function startBreak(state, minutes, wallNow) {
  const length = Math.max(1, Math.min(60, Number(minutes) || 5));
  const started = startFocus(state.doc.session, { now: wallNow, minutes: length, taskTitle: "Break" });
  if (started.error) return { ok: false, error: started.error };
  started.session.mode = "break";
  state.doc.session = started.session;
  log(state, null, `Break started for ${length} minutes. It will not count as focus.`, "timer");
  return { ok: true, message: `Break for ${length} minutes. This does not count as focus.` };
}

function addBill(state, input, wallNow) {
  const dayKey = dayKeyFromDate(new Date(state.sim));
  const item = pushItem(state, null, dayKey, {
    kind: "bill",
    title: input.label || "Vendor bill",
    label: input.label || "Vendor bill",
    body: "Entered on this device. Not a sample row.",
    amount: Number(input.amount) || 0,
    amountPaid: Number(input.amountPaid) || 0,
    due: input.due || "",
    expectedCheck: input.expectedCheck || "",
    paid: Boolean(input.paid),
    sample: false,
    origin: "user",
  });
  const agent = state.agents.find(person => person.roomId === state.doc.activeRoom) || state.agents[0];
  item.roomId = agent?.roomId || "room-001";
  ensurePayablesSummary(state.doc, agent || { id: null, name: "Office", roomId: item.roomId }, dayKey);
  log(state, null, `Added vendor bill “${item.title}”.`, "user");
  return item;
}

function updateQuote(state, id, inputs) {
  const quote = state.doc.items.find(item => item.id === id && item.kind === "quote");
  if (!quote) return null;
  quote.inputs = { ...emptyQuoteInputs(), ...quote.inputs, ...inputs };
  quote.result = quoteFromInputs(quote.inputs);
  quote.body = quote.result.ok ? quote.result.note : quote.result.errors.join(" ");
  if (quote.result.material != null) {
    quote.body = `${quote.result.note} Material ${quote.result.material}. Stock units ${quote.result.stockUnits}. Next bar in ${quote.result.piecesUntilNextBar} piece(s). Method ${quote.result.pricingMethod || "unset"}.`;
  }
  return quote;
}

function advance(state, fromMs, toMs) {
  const events = [];
  let cursor = fromMs;
  let guard = 0;
  while (cursor < toMs - 0.5 && guard < 8) {
    guard += 1;
    const key = dayKeyFromDate(new Date(cursor));
    if (!state.plan || state.plan.dayKey !== key) {
      if (state.plan) {
        const summary = closeDay(state, state.plan.dayKey);
        if (summary) events.push(summary);
      }
      state.plan = buildDayPlan({
        agents: state.agents,
        library: state.library,
        dayKey: key,
        seed: seedFor(state, key),
      });
    }
    const dayStart = startOfLocalDay(new Date(cursor));
    const sliceEnd = Math.min(toMs, dayStart + DAY_MS);
    const prevMin = (cursor - dayStart) / MINUTE_MS;
    const nextMin = (sliceEnd - dayStart) / MINUTE_MS;
    events.push(...emitWindow(state, key, prevMin, nextMin));
    if (sliceEnd <= cursor) break;
    cursor = sliceEnd;
  }
  return events;
}

function emitWindow(state, dayKey, prevMin, nextMin) {
  const events = [];
  for (const agent of state.agents) {
    const life = state.doc.lifecycle[agent.id];
    if (life === "stopped" || life === "paused" || life === "quarantined") continue;
    if (state.jobs[agent.id]) continue;
    const blocks = state.plan.plans[agent.id]?.blocks || [];
    try {
      for (const block of blocks) {
        if (block.skipEmit) continue;
        if (!(block.end > prevMin && block.end <= nextMin)) continue;
        if (state.doc.applied[block.id]) continue;
        state.doc.applied[block.id] = true;
        const advanced = advanceWork(state.doc, agent, block, dayKey);
        const mem = ensureMemory(state.doc, agent);
        mem.events.push({ at: dayKey, text: block.title, action: "schedule" });
        if (advanced) {
          events.push(log(state, agent, advanced.text, "schedule"));
        } else {
          const item = itemFromBlock(state, agent, block, dayKey, `sched-${block.id}`);
          if (!state.doc.items.some(row => row.id === item.id)) state.doc.items.push(item);
          events.push(log(state, agent, block.title, "schedule"));
        }
      }
    } catch (error) {
      state.doc.lifecycle[agent.id] = "quarantined";
      ensureMemory(state.doc, agent).quarantined = true;
      events.push(log(state, agent, `Quarantined: ${String(error.message || error).slice(0, 160)}`, "system"));
    }
  }
  return events;
}

function itemFromBlock(state, agent, block, dayKey, id) {
  const kind = block.output?.kind || "note";
  let body = block.output?.body || "";
  let summary = null;
  if (kind === "payable-summary") {
    summary = summarizeBills(billsOf(state.doc), dayKey);
    body = `${summary.note} Unpaid ${summary.unpaid}. Float-gap exposure ${summary.floatGapExposure}. Due soon ${summary.dueSoon}.`;
  }
  return {
    id,
    kind,
    title: block.output?.title || block.title,
    body,
    summary,
    status: "active",
    createdAt: new Date(state.sim).toISOString(),
    dayKey,
    agentId: agent.id,
    agentName: agent.name,
    origin: "schedule",
    blockId: block.id,
    sample: false,
    issued: false,
    trashedAt: null,
    column: kind === "task" ? "NEXT" : null,
    inputs: kind === "quote" ? emptyQuoteInputs() : null,
    result: kind === "quote" ? quoteFromInputs({}) : null,
  };
}

function closeDay(state, dayKey) {
  const id = `summary-${dayKey}`;
  if (state.doc.items.some(item => item.id === id)) return null;
  const summary = dailySummary(state.doc, dayKey);
  const item = {
    id,
    kind: "summary",
    title: summary.title,
    body: summary.body,
    status: "active",
    createdAt: new Date(state.sim).toISOString(),
    dayKey,
    agentId: null,
    agentName: "Office",
    origin: "summary",
    sample: false,
    issued: false,
    trashedAt: null,
  };
  state.doc.items.push(item);
  return log(state, null, `Daily summary filed for ${dayKey}.`, "summary");
}

function reconcileSession(state, wallNow) {
  const session = state.doc.session;
  if (!session || session.status !== "running") return null;
  const due = endAt(session);
  if (due == null || wallNow < due) return null;
  const late = wallNow - due > 60 * 1000;
  const done = finishFocus(session, due, { needsReview: late });
  state.doc.session = null;
  state.doc.sessionHistory.push(done.record);
  if (done.record.countedForStreak) state.doc.honestCompletions += 1;
  let note = late
    ? "The focus block ended while this page was away. Marked needs review. No extra sessions were created."
    : "Focus block completed.";
  if (state.autoContinue && !late && !done.record.cancelled) {
    const wasBreak = session.mode === "break";
    const minutes = wasBreak ? 25 : (state.doc.honestCompletions % 4 === 0 ? 15 : 5);
    const started = startFocus(null, { now: due, minutes, taskTitle: wasBreak ? "Focus" : "Break" });
    if (!started.error) {
      started.session.mode = wasBreak ? "focus" : "break";
      state.doc.session = started.session;
      note = wasBreak
        ? "Break ended. Auto-continue started a 25 minute focus."
        : `Focus ended. Auto-continue started a ${minutes} minute break.`;
    }
  }
  return log(state, null, `${note} Honest: ${done.record.honest ? "yes" : "no"}.`, "timer");
}

function scrub(state, minute) {
  const dayStart = startOfLocalDay(new Date(state.sim));
  const next = dayStart + Math.max(0, Math.min(1439.99, minute)) * MINUTE_MS;
  state.doc.clockDetached = true;
  if (next > state.sim) advance(state, state.sim, next);
  state.sim = next;
  state.doc.clockMs = next;
}

function syncNow(state, wallNow) {
  state.wall = wallNow;
  state.sim = wallNow;
  state.doc.clockDetached = false;
  state.doc.clockMs = wallNow;
  const key = dayKeyFromDate(new Date(wallNow));
  state.plan = buildDayPlan({
    agents: state.agents,
    library: state.library,
    dayKey: key,
    seed: seedFor(state, key),
  });
}

function replayToday(state, nextSeed) {
  const key = dayKeyFromDate(new Date(state.sim));
  state.doc.lockedSeed[key] = nextSeed;
  state.seed = nextSeed;
  state.doc.items = state.doc.items.filter(item => !(item.origin === "schedule" && item.dayKey === key) && item.id !== `summary-${key}`);
  state.doc.log = state.doc.log.filter(line => !(line.origin === "schedule" && line.dayKey === key));
  for (const appliedId of Object.keys(state.doc.applied || {})) {
    if (String(appliedId).startsWith(key)) delete state.doc.applied[appliedId];
  }
  state.plan = buildDayPlan({
    agents: state.agents,
    library: state.library,
    dayKey: key,
    seed: nextSeed,
  });
  const dayStart = startOfLocalDay(new Date(state.sim));
  advance(state, dayStart, state.sim);
}

function adoptRoom(state, room) {
  const have = new Set(state.agents.map(agent => agent.id));
  const added = [];
  for (const agent of room.agents || []) {
    if (have.has(agent.id)) continue;
    const next = { ...agent, index: added.length, roomId: agent.roomId || room.room_id };
    state.agents.push(next);
    added.push(next);
    state.doc.lifecycle[next.id] = state.doc.holds[next.id] ? "stopped" : "running";
    ensureMemory(state.doc, next);
    const dayKey = state.plan.dayKey;
    const plan = buildDayPlan({ agents: [next], library: state.library, dayKey, seed: seedFor(state, dayKey) });
    state.plan.plans[next.id] = plan.plans[next.id];
  }
  if (added.length) advance(state, startOfLocalDay(new Date(state.sim)), state.sim);
  return added.length;
}

function poseFor(block) {
  if (!block) return "idle";
  if (block.category === "coffee" || block.category === "lunch") return "drink";
  if (block.category === "meeting" || block.category === "standup") return "talk";
  if (block.category === "print" || block.category === "filing" || block.station === "copier" || block.station === "filing") return "carry";
  if (block.station === "desk") return "type";
  return "idle";
}

function setLifecycle(state, id, next) {
  state.doc.lifecycle[id] = next;
  state.doc.holds[id] = next === "stopped";
  if (next === "running") state.doc.holds[id] = false;
}

function resetOne(state, id) {
  const agent = state.agents.find(item => item.id === id);
  if (!agent) return;
  resetAgentMemory(state.doc, agent);
}

function view(state) {
  const date = new Date(state.sim);
  const minute = minuteOfDay(date);
  const dayKey = dayKeyFromDate(date);
  const lighting = lightingForMinute(minute);
  return {
    minute,
    dayKey,
    clock: formatClock(minute),
    phase: lighting.phase,
    lighting,
    speed: state.speed,
    seed: seedFor(state, dayKey),
    activeRoom: state.doc.activeRoom,
    session: state.doc.session,
    agents: state.agents.map(agent => {
      const life = state.doc.lifecycle[agent.id] || "stopped";
      const block = life === "running" ? blockAt(state.plan.plans[agent.id]?.blocks || [], minute) : null;
      const onDuty = Boolean(block) && isOnDuty(agent.shift, minute);
      let status = "Off shift";
      if (life === "stopped") status = "Stopped";
      else if (life === "paused") status = "Paused";
      else if (life === "quarantined") status = "Quarantined";
      else if (block?.interrupt) status = "Interrupted";
      else if (onDuty) status = "Working";
      return {
        id: agent.id,
        name: agent.name,
        role: agent.role,
        shift: agent.shift,
        index: agent.index,
        roomId: agent.roomId || "room-001",
        roomName: agent.roomName || "",
        lifecycle: life,
        onDuty,
        station: block?.station || "entrance",
        task: block?.title || status,
        status,
        category: block?.category || "",
        pose: poseFor(block),
      };
    }),
  };
}

function seedFor(state, key) {
  if (state.doc.lockedSeed[key] == null) state.doc.lockedSeed[key] = state.seed;
  return state.doc.lockedSeed[key];
}

function log(state, agent, text, origin) {
  const date = new Date(state.sim);
  const entry = {
    id: nextId(state.doc, "log"),
    at: date.toISOString(),
    minute: Math.floor(minuteOfDay(date)),
    dayKey: dayKeyFromDate(date),
    agentId: agent?.id || null,
    agentName: agent?.name || "Office",
    text,
    origin,
  };
  addLog(state.doc, entry);
  return entry;
}

function countKinds(items) {
  const counts = {};
  for (const item of items) counts[item.kind] = (counts[item.kind] || 0) + 1;
  return counts;
}

function verb(action) {
  const verbs = {
    "invoice.create": "draft an invoice",
    "quote.draft": "work the quote",
    "payables.review": "read payables",
    "meeting.prep": "prep the meeting",
    "task.create": "add a task",
    "trash.drop": "use the trash can",
    "trash.undo": "undo a delete",
    "copy.place": "use the photocopier",
    "timer.start": "start a focus block",
    "inbox.check": "check the inbox",
    "status.office": "read who is on duty",
    "backup.note": "write a backup checklist",
  };
  return verbs[action] || "handle that request";
}
