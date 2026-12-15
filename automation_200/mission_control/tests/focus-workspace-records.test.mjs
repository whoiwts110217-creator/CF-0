import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { emptyDocument } from "../dist/focus-workspace/model.mjs";
import { addInvoiceLine, advanceWork, argueFeedback, dailySummary, ensureDraftInvoice, moveCard, observeCommand, proposeFeedback, reviewProposal, setInvoiceFields } from "../dist/focus-workspace/records.mjs";
import { createOffice } from "../dist/focus-workspace/sim.mjs";

const root = new URL("../dist/focus-workspace/data/", import.meta.url);
const library = JSON.parse(readFileSync(new URL("task-library.json", root), "utf8")).tasks;
const room = JSON.parse(readFileSync(new URL("room-001.json", root), "utf8"));
const agents = room.agents;

test("invoice lines stay unpriced until edited and the total is the sum", () => {
  const doc = emptyDocument();
  const agent = { ...agents[3], roomId: "room-001" };
  const invoice = ensureDraftInvoice(doc, agent, "2026-06-15", "voice");
  addInvoiceLine(invoice, "Labor");
  assert.equal(invoice.total, 0);
  assert.equal(invoice.unpriced, 1);
  assert.equal(invoice.issued, false);
  setInvoiceFields(invoice, { billTo: "", lines: [{ description: "Labor", qty: 2, amount: 40 }, { description: "Stock", qty: 1, amount: null }] });
  assert.equal(invoice.total, 80);
  assert.equal(invoice.unpriced, 1);
  assert.match(invoice.body, /Not emailed/);
});

test("a meeting step files an action card and the day summary reads the records", () => {
  const doc = emptyDocument();
  const agent = { ...agents[0], roomId: "room-001" };
  const block = { category: "meeting", title: "Start a meeting prep note with a blank agenda" };
  const result = advanceWork(doc, agent, block, "2026-06-15");
  assert.equal(result.primary.kind, "meeting");
  assert.equal(result.card.column, "NEXT");
  assert.equal(result.card.meetingId, result.primary.id);
  moveCard(result.card, "NOW");
  const summary = dailySummary(doc, "2026-06-15");
  assert.match(summary.body, /Meetings/);
  assert.match(summary.body, /NOW 1/);
  assert.match(summary.body, /Nothing was emailed/);
});

test("feedback can be pushed back and then accepted without inventing a model reply", () => {
  const thread = { revisions: [], status: "open" };
  const first = argueFeedback(thread, "The lamp is too bright", "2026-06-15T10:00:00");
  assert.equal(first.accepted, false);
  assert.match(first.reply, /lamp is too bright/);
  assert.match(proposeFeedback("x"), /does not edit the program/);
  const second = argueFeedback(thread, "accept", "2026-06-15T10:05:00");
  assert.equal(second.accepted, true);
  assert.equal(thread.status, "accepted");
  assert.match(thread.acceptedText, /lamp is too bright/);
});

test("a repeated command becomes a proposal the owner can approve", () => {
  const doc = emptyDocument();
  assert.equal(observeCommand(doc, "invoice.create"), null);
  assert.equal(observeCommand(doc, "invoice.create"), null);
  const proposal = observeCommand(doc, "invoice.create");
  assert.equal(proposal.status, "queued");
  const approved = reviewProposal(doc, proposal.id, "approve");
  assert.equal(approved.ok, true);
  assert.equal(doc.localSkills.length, 1);
  assert.equal(doc.localSkills[0].action, "invoice.create");
  assert.equal(reviewProposal(doc, proposal.id, "approve").ok, false);
});

test("the morning's invoice work is one draft with lines, not a pile of blank invoices", () => {
  const office = createOffice({
    agents, library, utterances: [], skills: [],
    now: new Date(2026, 5, 15, 11, 0, 0, 0).getTime(),
    seed: 4,
    motionMs: 0,
  });
  const invoices = office.document().items.filter(item => item.kind === "invoice" && item.roomId === "room-001");
  assert.equal(invoices.length, 1);
  assert.ok(invoices[0].fields.lines.length >= 1);
  assert.equal(invoices[0].issued, false);
  const board = office.document().items.filter(item => item.kind === "task");
  assert.ok(board.length >= 1);
  const meeting = office.document().items.find(item => item.kind === "meeting");
  if (meeting) assert.ok(meeting.followUps.length >= 1);
});
