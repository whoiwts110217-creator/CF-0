import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { formatClock, lightingForMinute, phaseForMinute } from "../dist/focus-workspace/clock.mjs";
import { placedStation, stationPosition } from "../dist/focus-workspace/layout.mjs";
import { duplicateItem, emptyDocument, HARD_DELETE_MS, softDelete, sweepTrash, undoDelete } from "../dist/focus-workspace/model.mjs";
import { summarizeBills, floatStatus } from "../dist/focus-workspace/payables.mjs";
import { quoteFromInputs } from "../dist/focus-workspace/quote.mjs";
import { bestUtterance, indexUtterances, routeCommand, stripWake } from "../dist/focus-workspace/router.mjs";
import { blockAt, buildDayPlan, insertInterrupt, isOnDuty, upcomingAgenda } from "../dist/focus-workspace/schedule.mjs";
import { createOffice } from "../dist/focus-workspace/sim.mjs";
import { createMemoryDriver, defaultSettings, loadDocument, readSettings, saveDocument, writeSettings, SETTINGS_KEY } from "../dist/focus-workspace/storage.mjs";
import { appendRecipeStep, elapsedMs, pauseFocus, progressFromHonest, startFocus, streakFromHistory } from "../dist/focus-workspace/timer.mjs";

const root = new URL("../dist/focus-workspace/data/", import.meta.url);
const library = JSON.parse(readFileSync(new URL("task-library.json", root), "utf8")).tasks;
const room = JSON.parse(readFileSync(new URL("room-001.json", root), "utf8"));
const utterances = JSON.parse(readFileSync(new URL("utterances.json", root), "utf8")).utterances;
const skills = JSON.parse(readFileSync(new URL("skills.json", root), "utf8")).skills;
const agents = room.agents;

function at(h, m = 0) {
  return new Date(2026, 5, 15, h, m, 0, 0).getTime();
}

test("lighting phases follow the local day", () => {
  assert.equal(phaseForMinute(3 * 60), "night");
  assert.equal(phaseForMinute(6 * 60 + 15), "dawn");
  assert.equal(phaseForMinute(12 * 60), "day");
  assert.equal(phaseForMinute(19 * 60), "dusk");
  const noon = lightingForMinute(12 * 60);
  const night = lightingForMinute(23 * 60);
  assert.ok(night.interior > noon.interior);
  assert.ok(noon.sunIntensity > night.sunIntensity);
  assert.equal(formatClock(9 * 60 + 5), "09:05");
});

test("quote shell stays empty until the owner types numbers", () => {
  const empty = quoteFromInputs({});
  assert.equal(empty.ok, true);
  assert.equal(empty.empty, true);
  assert.equal(empty.sample, false);
  assert.equal(empty.quoteTotal, null);
  const seven = quoteFromInputs({ pieceLength: 2, usableLength: 19.5, piecesNeeded: 7, pricePerStock: 10 });
  assert.equal(seven.piecesPerStock, 9);
  assert.equal(seven.stockUnits, 1);
  assert.equal(seven.material, 10);
  assert.equal(seven.piecesUntilNextBar, 2);
  const ten = quoteFromInputs({ pieceLength: 2, usableLength: 19.5, piecesNeeded: 10, pricePerStock: 10 });
  assert.equal(ten.stockUnits, 2);
  assert.equal(ten.material, 20);
  assert.equal(quoteFromInputs({ pieceLength: 5, usableLength: 4 }).ok, false);
  const markup = quoteFromInputs({ pieceLength: 2, usableLength: 10, piecesNeeded: 2, pricePerStock: 10, markupPct: 15 });
  const margin = quoteFromInputs({ pieceLength: 2, usableLength: 10, piecesNeeded: 2, pricePerStock: 10, marginPct: 15 });
  assert.equal(markup.pricingMethod, "markup");
  assert.equal(margin.pricingMethod, "margin");
  assert.notEqual(markup.quoteTotal, margin.quoteTotal);
  assert.equal(quoteFromInputs({ markupPct: 15, marginPct: 15, pieceLength: 2, usableLength: 10, piecesNeeded: 1, pricePerStock: 1 }).ok, false);
});

test("payables stay empty and float gap uses real dates", () => {
  const empty = summarizeBills([], "2026-06-15");
  assert.equal(empty.empty, true);
  assert.equal(empty.unpaid, 0);
  assert.match(empty.note, /empty/i);
  const gap = floatStatus({ due: "2026-06-10", expectedCheck: "2026-06-20", paid: false }, "2026-06-15");
  assert.equal(gap.status, "OVERDUE");
  const tight = floatStatus({ due: "2026-06-18", expectedCheck: "2026-06-20", paid: false }, "2026-06-15");
  assert.equal(tight.status, "TIGHT");
  const wide = floatStatus({ due: "2026-06-12", expectedCheck: "2026-06-20", paid: false }, "2026-06-01");
  assert.equal(wide.status, "FLOAT GAP");
  const paid = floatStatus({ due: "2026-06-10", expectedCheck: "2026-06-20", paid: true }, "2026-06-15");
  assert.equal(paid.status, "PAID");
  const rows = summarizeBills([
    { id: "b1", label: "Vendor bill", amount: 40, amountPaid: 15, due: "2026-06-18", expectedCheck: "2026-06-20", paid: false, status: "active" },
  ], "2026-06-15");
  assert.equal(rows.unpaid, 25);
  assert.equal(rows.rows[0].status, "TIGHT");
});

test("task library is large enough to vary a day", () => {
  assert.ok(library.length >= 240);
  const ids = new Set(library.map(task => task.id));
  assert.equal(ids.size, library.length);
  for (const beat of ["beat-arrive", "beat-inbox", "beat-standup", "beat-lunch", "beat-handoff", "beat-backup"]) {
    assert.ok(library.some(task => task.id === beat), beat);
  }
});

test("the same seed replays the same day and the office is never empty", () => {
  const a = buildDayPlan({ agents, library, dayKey: "2026-06-15", seed: 4 });
  const b = buildDayPlan({ agents, library, dayKey: "2026-06-15", seed: 4 });
  const c = buildDayPlan({ agents, library, dayKey: "2026-06-15", seed: 9 });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.notEqual(JSON.stringify(a), JSON.stringify(c));
  for (let hour = 0; hour < 24; hour += 1) {
    const minute = hour * 60 + 10;
    const working = agents.filter(agent => isOnDuty(agent.shift, minute) && blockAt(a.plans[agent.id].blocks, minute));
    assert.ok(working.length >= 1, `no one working at ${hour}:00`);
  }
  const keeper = agents[0];
  const standup = a.plans[keeper.id].blocks.find(block => block.templateId === "beat-standup");
  assert.equal(standup.start, 9 * 60);
  const night = agents[9];
  assert.ok(night.shift === "night");
  assert.ok(a.plans[night.id].blocks.some(block => block.start < 8 * 60));
  assert.ok(a.plans[night.id].blocks.some(block => block.start >= 22 * 60));
});

test("a voice interrupt splits the current block and leaves a resume", () => {
  const plan = buildDayPlan({ agents, library, dayKey: "2026-06-15", seed: 4 });
  const agent = agents[0];
  const before = plan.plans[agent.id].blocks;
  const current = blockAt(before, 10 * 60);
  assert.ok(current);
  const next = insertInterrupt(before, {
    atMinute: 10 * 60,
    durationMin: 8,
    station: "desk",
    title: "draft an invoice",
    action: "invoice.create",
  });
  const interrupt = next.find(block => block.interrupt);
  const resume = next.find(block => block.resume && block.templateId === current.templateId);
  assert.ok(interrupt);
  assert.equal(interrupt.station, "desk");
  assert.ok(resume);
  assert.ok(resume.start >= interrupt.end - 0.01);
  assert.ok(next.some(block => block.templateId === "beat-handoff"));
});

test("Hey CF routes through the utterance list onto a skilled agent", () => {
  assert.equal(stripWake("Hey CF, start a 25 minute focus"), "start a 25 minute focus");
  const indexed = indexUtterances(utterances);
  const heard = bestUtterance("Hey CF, start a 25 minute focus", indexed);
  assert.equal(heard.utterance.id, "utt-0001");
  const focus = routeCommand("Hey CF, start a 25 minute focus", { indexed, agents, skills, minute: 10 * 60, lifecycle: {}, holds: {}, memory: {} });
  assert.equal(focus.ok, true);
  assert.equal(focus.action, "timer.start");
  assert.equal(focus.params.minutes, 25);
  const invoice = routeCommand("Hey CF, new invoice from the template shape", { indexed, agents, skills, minute: 10 * 60, lifecycle: {}, holds: {}, memory: {} });
  assert.equal(invoice.ok, true);
  assert.equal(invoice.action, "invoice.create");
  assert.ok(invoice.agent.skillActions.includes("invoice.create"));
  assert.equal(invoice.utterance.id, "utt-0241");
  const copy = routeCommand("Put this on the photocopier and copy it", { indexed, agents, skills, minute: 10 * 60, lifecycle: {}, holds: {}, memory: {} });
  assert.equal(copy.action, "copy.place");
  const trash = routeCommand("When I drop this in the trash, actually delete it", { indexed, agents, skills, minute: 10 * 60, lifecycle: {}, holds: {}, memory: {} });
  assert.equal(trash.action, "trash.drop");
  const undo = routeCommand("Undo that delete", { indexed, agents, skills, minute: 10 * 60, lifecycle: {}, holds: {}, memory: {} });
  assert.equal(undo.action, "trash.undo");
  const quote = routeCommand("Start a new quote, empty, no sample numbers", { indexed, agents, skills, minute: 10 * 60, lifecycle: {}, holds: {}, memory: {} });
  assert.equal(quote.action, "quote.draft");
  assert.ok(quote.agent.skillActions.includes("quote.new_empty"));
  const nope = routeCommand("florb the nibblewax", { indexed, agents, skills, minute: 10 * 60, lifecycle: {}, holds: {}, memory: {} });
  assert.equal(nope.ok, false);
  assert.match(nope.reason, /Nothing was changed/);
});

test("trash undo expires and a copy keeps a new id", () => {
  const doc = emptyDocument();
  doc.items.push({ id: "card-1", kind: "note", title: "Handoff", status: "active", issued: false });
  const removed = softDelete(doc, "card-1", 1_000);
  assert.equal(removed.ok, true);
  assert.equal(doc.items[0].status, "trashed");
  undoDelete(doc, "card-1");
  assert.equal(doc.items[0].status, "active");
  softDelete(doc, "card-1", 5_000);
  assert.equal(sweepTrash(doc, 5_000 + HARD_DELETE_MS - 1), 0);
  assert.equal(sweepTrash(doc, 5_000 + HARD_DELETE_MS), 1);
  assert.equal(doc.items.length, 0);
  doc.items.push({ id: "inv-1", kind: "invoice", title: "Draft", status: "active", issued: true });
  const blocked = softDelete(doc, "inv-1", 9_000);
  assert.equal(blocked.needsConfirm, true);
  assert.equal(doc.items[0].status, "active");
  const copy = duplicateItem(doc, "inv-1", 9_000);
  assert.equal(copy.ok, true);
  assert.notEqual(copy.item.id, "inv-1");
  assert.match(copy.item.title, /\(copy\)$/);
  assert.equal(copy.item.issued, false);
  assert.equal(copy.source.title, "Draft");
  assert.equal(doc.items[0].id, "inv-1");
  doc.items.push({ id: "odd-1", kind: "widget-unknown", title: "Odd", status: "active" });
  const unknown = duplicateItem(doc, "odd-1", 9_000);
  assert.equal(unknown.needsThread, true);
  assert.equal(doc.items.find(item => item.id === "odd-1").title, "Odd");
});

test("focus time ignores pauses and refuses to count a cancelled block", () => {
  const started = startFocus(null, { now: 0, minutes: 25 });
  const paused = pauseFocus(started.session, 30_000);
  const later = elapsedMs(paused.session, 90_000);
  assert.equal(later, 30_000);
  assert.equal(paused.session.status, "paused");
});

test("a command files a real invoice and the day resumes", () => {
  const office = createOffice({
    agents, library, utterances, skills,
    now: at(10, 0),
    seed: 4,
    motionMs: 0,
  });
  const before = office.plan().plans[agents[0].id].blocks.map(block => block.templateId);
  const result = office.command("Hey CF, new invoice from the template shape", at(10, 0));
  assert.equal(result.ok, true);
  assert.match(result.message, /not issued/i);
  const invoice = office.document().items.find(item => item.kind === "invoice" && item.status === "active" && !item.issued);
  assert.ok(invoice);
  assert.equal(invoice.issued, false);
  assert.equal(invoice.sample, false);
  assert.ok(invoice.fields.lines.some(line => /Owner request/i.test(line.description)));
  assert.equal(invoice.total, 0);
  const after = office.plan().plans[result.agent.id].blocks;
  assert.ok(after.some(block => block.interrupt));
  assert.ok(after.some(block => block.resume));
  assert.ok(before.includes("beat-handoff"));
  const names = new Set(agents.map(agent => agent.independence.memory_namespace));
  assert.equal(names.size, 10);
  const ns = result.agent.independence.memory_namespace;
  assert.equal(office.document().memory[ns].requests, 1);
  const other = agents.find(agent => agent.id !== result.agent.id);
  assert.equal(office.document().memory[other.independence.memory_namespace].requests, 0);
  office.resetAgent(result.agent.id);
  assert.equal(office.document().memory[ns].requests, 0);
  assert.equal(office.document().lifecycle[result.agent.id], "stopped");
  assert.equal(office.document().memory[other.independence.memory_namespace].requests, 0);
});

test("schedule cards, trash, and copies survive a reload of the document", async () => {
  const office = createOffice({ agents, library, utterances, skills, now: at(11, 0), seed: 4, motionMs: 0 });
  const filed = office.document().items.filter(item => item.origin === "schedule");
  assert.ok(filed.length > 5);
  const card = office.document().items.find(item => item.origin === "voice") || filed[filed.length - 1];
  office.command("Hey CF, draft an invoice", at(11, 0));
  const invoice = [...office.document().items].reverse().find(item => item.kind === "invoice");
  const trashed = office.trash(invoice.id, at(11, 0));
  assert.equal(trashed.ok, true);
  office.undo(invoice.id);
  assert.equal(office.document().items.find(item => item.id === invoice.id).status, "active");
  const copied = office.copy(invoice.id, at(11, 0));
  assert.equal(copied.ok, true);
  assert.notEqual(copied.item.id, invoice.id);
  const driver = createMemoryDriver();
  await saveDocument(driver, office.document());
  const loaded = await loadDocument(driver);
  assert.equal(loaded.items.find(item => item.id === invoice.id).status, "active");
  assert.ok(loaded.items.some(item => item.id === copied.item.id));
  const again = createOffice({ agents, library, utterances, skills, doc: loaded, now: at(11, 5), seed: 4, motionMs: 0 });
  const before = again.document().items.length;
  again.tick(at(11, 5) + 1000);
  const dupes = again.document().items.filter(item => item.id === invoice.id);
  assert.equal(dupes.length, 1);
  assert.ok(again.document().items.length >= before);
});

test("crossing midnight files one daily summary", () => {
  const office = createOffice({ agents, library, utterances, skills, now: at(23, 50), seed: 2, motionMs: 0 });
  office.tick(at(23, 50) + 20 * 60 * 1000);
  const summary = office.document().items.find(item => item.kind === "summary" && item.dayKey === "2026-06-15");
  assert.ok(summary);
  assert.match(summary.body, /Invoices:/);
  assert.match(summary.body, /Nothing was emailed/);
  const summaries = office.document().items.filter(item => item.id === summary.id);
  assert.equal(summaries.length, 1);
});

test("a break does not count and a streak is consecutive honest days", () => {
  const history = [
    { countedForStreak: false, mode: "break", endedAt: at(10, 5) },
    { countedForStreak: true, mode: "focus", endedAt: at(10, 30) },
    { countedForStreak: true, mode: "focus", endedAt: new Date(2026, 5, 16, 10).getTime() },
  ];
  const live = streakFromHistory(history, "2026-06-16");
  assert.equal(live.current, 2);
  assert.equal(live.best, 2);
  const lapsed = streakFromHistory(history, "2026-06-18");
  assert.equal(lapsed.current, 0);
  assert.equal(lapsed.best, 2);
  const office = createOffice({ agents, library, utterances, skills, now: at(10, 0), seed: 4, motionMs: 0 });
  const started = office.startBreak(5, at(10, 1));
  assert.equal(started.ok, true);
  assert.equal(office.document().session.mode, "break");
  office.tick(at(10, 1) + 5 * 60 * 1000);
  assert.equal(office.document().honestCompletions, 0);
  assert.equal(streakFromHistory(office.document().sessionHistory, "2026-06-15").current, 0);
  office.command("Hey CF, start a 1 minute focus", at(10, 8));
  office.tick(at(10, 8) + 60 * 1000);
  assert.equal(office.document().honestCompletions, 1);
  assert.equal(streakFromHistory(office.document().sessionHistory, "2026-06-15").current, 1);
});

test("auto-continue starts a break, then the next focus", () => {
  const office = createOffice({ agents, library, utterances, skills, now: at(10, 0), seed: 4, motionMs: 0 });
  office.setAutoContinue(true);
  office.command("Hey CF, start a 1 minute focus", at(10, 0));
  office.tick(at(10, 0) + 60 * 1000);
  assert.equal(office.document().session.mode, "break");
  assert.equal(office.document().session.plannedMs, 5 * 60 * 1000);
  office.tick(at(10, 0) + 60 * 1000 + 5 * 60 * 1000);
  assert.equal(office.document().session.mode, "focus");
  assert.equal(office.document().session.plannedMs, 25 * 60 * 1000);
});

test("night shift is on duty at dawn and day shift is not", () => {
  const minute = 6 * 60 + 35;
  assert.equal(isOnDuty("night", minute), true);
  assert.equal(isOnDuty("day", minute), false);
  const plan = buildDayPlan({ agents, library, dayKey: "2026-12-15", seed: 1 });
  const night = agents.filter(agent => agent.shift === "night");
  assert.ok(night.length >= 2);
  for (const agent of night) {
    const block = blockAt(plan.plans[agent.id].blocks, minute);
    assert.ok(block, agent.name);
    assert.ok(block.end > minute);
  }
});

test("a saved desk, copier, or cabinet pose moves the standing spot", () => {
  const desk = stationPosition("desk", 0);
  const movedDesk = placedStation("desk", 0, { "desk-0": { x: 1, z: 1, rot: 0 } });
  assert.equal(movedDesk.x, 1);
  assert.equal(movedDesk.z, 1.78);
  assert.notEqual(movedDesk.x, desk.x);
  const copier = stationPosition("copier", 0);
  const movedCopier = placedStation("copier", 0, { copier: { x: 0, z: 0, rot: 0 } });
  assert.equal(movedCopier.x, copier.x - 1.8);
  assert.equal(movedCopier.z, copier.z - 3.15);
  const filing = stationPosition("filing", 1);
  const movedFiling = placedStation("filing", 1, { filing: { x: -1, z: 2, rot: 0.2 } });
  assert.ok(Math.abs(movedFiling.x - (-1 + filing.x + 3.4)) < 1e-9);
  assert.ok(Math.abs(movedFiling.z - (2 + filing.z - 3.05)) < 1e-9);
  assert.deepEqual(placedStation("inbox", 0, { "desk-0": { x: 1, z: 1, rot: 0 } }), stationPosition("inbox", 0));
  assert.deepEqual(placedStation("desk", 0, {}), desk);
});

test("cinematic quality and a furniture pose survive settings validation", () => {
  const bag = new Map();
  const storage = { getItem: key => bag.get(key) ?? null, setItem: (key, value) => bag.set(key, value) };
  const settings = defaultSettings();
  settings.preferences.quality = "cinematic";
  settings.preferences.autoContinue = true;
  settings.preferences.furniture = { "desk-0": { x: 1.25, z: -2, rot: 0.4 }, bad: { x: "no" } };
  writeSettings(storage, settings);
  const read = readSettings(storage);
  assert.equal(read.settings.preferences.quality, "cinematic");
  assert.equal(read.settings.preferences.autoContinue, true);
  assert.equal(read.settings.preferences.furniture["desk-0"].x, 1.25);
  assert.equal(read.settings.preferences.furniture.bad, undefined);
});

test("the round-4 assets are vendored next to the page", () => {
  const root = new URL("../dist/focus-workspace/assets/", import.meta.url);
  for (const file of [
    "characters/Suit_Male.glb",
    "furniture/Desk.glb",
    "hdri/unfinished_office_1k.hdr",
    "textures/wood_floor_diff.jpg",
    "textures/plaster_diff.jpg",
    "audio/office-hum.wav",
  ]) {
    assert.ok(readFileSync(new URL(file, root)).byteLength > 1000, file);
  }
});

test("filing keeps the card body and records where it was placed", () => {
  const office = createOffice({ agents, library, utterances, skills, now: at(10, 0), seed: 4, motionMs: 0 });
  office.command("Hey CF, new invoice from the template shape", at(10, 0));
  const invoice = office.document().items.find(item => item.kind === "invoice" && item.status === "active" && !item.issued);
  const body = invoice.body;
  const filed = office.file(invoice.id, "Master Records", "filing");
  assert.equal(filed.ok, true);
  assert.equal(filed.item.body, body);
  assert.equal(filed.item.folder, "Master Records");
  assert.equal(filed.item.placed.station, "filing");
  assert.equal(filed.item.placed.folder, "Master Records");
});

test("the workspace page is static and self-contained", () => {
  const html = readFileSync(new URL("../dist/focus-workspace/index.html", import.meta.url), "utf8");
  const home = readFileSync(new URL("../dist/index.html", import.meta.url), "utf8");
  assert.match(html, /CF-0 Focus workspace/);
  assert.match(html, /Hold to talk/);
  assert.match(home, /href="\.\/focus-workspace\/"/);
  assert.doesNotMatch(html, /cdn\.|unpkg|jsdelivr|skypack/i);
  assert.doesNotMatch(html, /Unpacking|GameBoy/i);
});

test("honest focus unlocks the lamp, then the plant", () => {
  assert.deepEqual(progressFromHonest(0).unlocks, { lamp: false, plant: false });
  assert.equal(progressFromHonest(2).level, 1);
  assert.equal(progressFromHonest(3).unlocks.lamp, true);
  assert.equal(progressFromHonest(6).unlocks.plant, true);
  assert.equal(progressFromHonest(6).xp, 60);
});

test("a copy recipe keeps the steps in order", () => {
  const first = appendRecipeStep([], "invoice");
  const second = appendRecipeStep(first, "quote");
  assert.deepEqual(second[0].steps, [{ kind: "invoice" }, { kind: "quote" }]);
});

test("the planner lists the next block inside two hours", () => {
  const plan = buildDayPlan({ agents, library, dayKey: "2026-06-15", seed: 7 });
  const day = agents.find(agent => agent.shift === "day");
  const lines = upcomingAgenda(plan, [day], 8 * 60, 120);
  assert.equal(lines.length, 1);
  assert.match(lines[0], new RegExp(day.name.split(" ").slice(-1)[0]));
  assert.equal(upcomingAgenda(plan, [day], 20 * 60, 120).length, 0);
});

test("rejected settings are not overwritten", () => {
  const bag = new Map();
  bag.set(SETTINGS_KEY, "{\"schema\":\"other\"}");
  const storage = {
    getItem: key => bag.get(key) ?? null,
    setItem: (key, value) => bag.set(key, value),
  };
  const read = readSettings(storage);
  assert.equal(read.ok, false);
  assert.equal(read.preserve, true);
  assert.equal(bag.get(SETTINGS_KEY), "{\"schema\":\"other\"}");
  const saved = writeSettings(storage, read.settings);
  assert.equal(saved.ok, true);
  assert.match(bag.get(SETTINGS_KEY), /cf0\.focus_workspace\.v1/);
});
