/** Living business records. Amounts stay blank until someone types them. */

import { nextId } from "./model.mjs";
import { quoteFromInputs } from "./quote.mjs";
import { summarizeBills } from "./payables.mjs";

export const COLUMNS = ["BACKLOG", "NEXT", "NOW", "DONE"];

export function recomputeInvoice(invoice) {
  const lines = invoice.fields?.lines || [];
  let total = 0;
  let unpriced = 0;
  for (const line of lines) {
    const qty = Number(line.qty);
    const raw = line.amount;
    const priced = raw != null && raw !== "" && Number.isFinite(Number(raw));
    if (!priced) unpriced += 1;
    else total += (Number.isFinite(qty) ? qty : 0) * Number(raw);
  }
  invoice.total = Math.round(total * 100) / 100;
  invoice.unpriced = unpriced;
  const state = invoice.issued ? "Issued" : "Draft";
  invoice.body = `${state} total ${invoice.total}. ${lines.length} line(s), ${unpriced} still unpriced. Not emailed.`;
  invoice.title = invoice.title || `Draft invoice ${invoice.fields?.number || ""}`.trim();
  return invoice;
}

export function setInvoiceFields(invoice, patch) {
  invoice.fields = { from: "", billTo: "", number: "", date: "", terms: "", lines: [], internalNote: "Not sent.", ...invoice.fields };
  for (const key of ["from", "billTo", "terms", "internalNote"]) {
    if (patch[key] != null) invoice.fields[key] = String(patch[key]).slice(0, 180);
  }
  if (Array.isArray(patch.lines)) {
    invoice.fields.lines = patch.lines.map(line => ({
      description: String(line.description || "").slice(0, 160),
      qty: line.qty == null || line.qty === "" ? 1 : Number(line.qty),
      amount: line.amount == null || line.amount === "" ? null : Number(line.amount),
    }));
  }
  return recomputeInvoice(invoice);
}

export function ensureDraftInvoice(doc, agent, dayKey, origin = "schedule") {
  const roomId = agent.roomId || "room-001";
  let invoice = doc.items.find(item => item.kind === "invoice" && item.status === "active" && !item.copyOf && !item.issued && item.dayKey === dayKey && item.roomId === roomId);
  if (invoice) return invoice;
  const number = `INV-${dayKey}-${roomId}`;
  invoice = baseItem(doc, agent, dayKey, {
    id: `inv-${roomId}-${dayKey}`,
    kind: "invoice",
    title: `Draft invoice ${number}`,
    origin,
    roomId,
    issued: false,
    fields: { from: "", billTo: "", number, date: dayKey, terms: "", lines: [], internalNote: "Not sent." },
    total: 0,
  });
  recomputeInvoice(invoice);
  doc.items.push(invoice);
  return invoice;
}

export function addInvoiceLine(invoice, description) {
  invoice.fields = invoice.fields || { lines: [] };
  invoice.fields.lines = invoice.fields.lines || [];
  invoice.fields.lines.push({ description: String(description || "Line").slice(0, 160), qty: 1, amount: null });
  return recomputeInvoice(invoice);
}

export function ensureQuote(doc, agent, dayKey) {
  const roomId = agent.roomId || "room-001";
  let quote = doc.items.find(item => item.kind === "quote" && item.status === "active" && !item.copyOf && item.dayKey === dayKey && item.roomId === roomId);
  if (quote) return quote;
  quote = baseItem(doc, agent, dayKey, {
    id: `quote-${roomId}-${dayKey}`,
    kind: "quote",
    title: "Empty quote shell",
    roomId,
    inputs: { customerLabel: "", pieceLength: null, usableLength: null, piecesNeeded: null, pricePerStock: null, laborHours: null, shopRate: null, consumables: null, outsideServices: null, markupPct: null, marginPct: null },
    result: quoteFromInputs({}),
    checklist: [],
  });
  quote.body = quote.result.note;
  doc.items.push(quote);
  return quote;
}

export function noteQuoteStep(quote, title) {
  quote.checklist = quote.checklist || [];
  if (!quote.checklist.includes(title)) quote.checklist.push(title);
  quote.result = quoteFromInputs(quote.inputs || {});
  const math = quote.result.material != null
    ? ` Material ${quote.result.material}. Stock units ${quote.result.stockUnits}. Next bar in ${quote.result.piecesUntilNextBar} piece(s).`
    : " No prices entered.";
  quote.body = `${quote.result.ok ? quote.result.note : quote.result.errors.join(" ")}${math} Steps noted: ${quote.checklist.length}.`;
  return quote;
}

export function ensurePayablesSummary(doc, agent, dayKey) {
  const roomId = agent.roomId || "room-001";
  const id = `payables-${roomId}-${dayKey}`;
  const bills = doc.items.filter(item => item.kind === "bill" && item.status !== "trashed" && (!item.roomId || item.roomId === roomId));
  const summary = summarizeBills(bills, dayKey);
  let card = doc.items.find(item => item.id === id);
  const body = `${summary.note} Unpaid ${summary.unpaid}. Float-gap exposure ${summary.floatGapExposure}. Due soon ${summary.dueSoon}.`;
  if (!card) {
    card = baseItem(doc, agent, dayKey, {
      id,
      kind: "payable-summary",
      title: summary.empty ? "Payables ledger is empty" : `Payables unpaid ${summary.unpaid}`,
      roomId,
      summary,
      body,
    });
    doc.items.push(card);
  } else {
    card.title = summary.empty ? "Payables ledger is empty" : `Payables unpaid ${summary.unpaid}`;
    card.summary = summary;
    card.body = body;
  }
  return card;
}

export function addBoardCard(doc, agent, dayKey, title, column = "NEXT", extra = {}) {
  if (!COLUMNS.includes(column)) column = "NEXT";
  const card = baseItem(doc, agent, dayKey, {
    kind: "task",
    title: String(title).slice(0, 180),
    column,
    body: `On the work board in ${column}.`,
    ...extra,
  });
  doc.items.push(card);
  return card;
}

export function moveCard(card, column) {
  if (!COLUMNS.includes(column)) return card;
  card.column = column;
  card.body = `On the work board in ${column}.`;
  return card;
}

export function advanceWork(doc, agent, block, dayKey) {
  const category = block.category;
  const title = block.title;
  if (category === "invoice") {
    const invoice = ensureDraftInvoice(doc, agent, dayKey);
    addInvoiceLine(invoice, title);
    return { primary: invoice, text: `Added an unpriced line to ${invoice.fields.number}. Total ${invoice.total}.` };
  }
  if (category === "quote") {
    const quote = ensureQuote(doc, agent, dayKey);
    noteQuoteStep(quote, title);
    return { primary: quote, text: `Noted a quote step. ${quote.body}` };
  }
  if (category === "payables") {
    const summary = ensurePayablesSummary(doc, agent, dayKey);
    return { primary: summary, text: summary.body };
  }
  if (category === "meeting") return openMeetingStep(doc, agent, dayKey, title);
  if (category === "deep_work" || category === "call" || category === "print" || category === "filing") {
    const moved = promoteOne(doc, agent);
    if (moved) return { primary: moved, text: `Moved “${moved.title}” to NOW.` };
    const card = addBoardCard(doc, agent, dayKey, title, "NOW");
    return { primary: card, text: `Opened “${title}” in NOW.` };
  }
  if (category === "report" || category === "handoff") {
    const done = doc.items.filter(item => item.kind === "task" && item.status === "active" && item.agentId === agent.id && item.column === "NOW");
    done.forEach(card => moveCard(card, "DONE"));
    const report = baseItem(doc, agent, dayKey, {
      kind: category === "handoff" ? "handoff" : "report",
      title,
      body: done.length ? `Moved ${done.length} NOW card(s) to DONE.` : "Nothing was in NOW to close.",
    });
    doc.items.push(report);
    return { primary: report, text: report.body };
  }
  if (category === "board" || category === "follow_up") {
    const card = addBoardCard(doc, agent, dayKey, title, category === "board" ? "BACKLOG" : "NEXT");
    return { primary: card, text: `Filed “${title}” on ${card.column}.` };
  }
  return null;
}

export function openMeetingStep(doc, agent, dayKey, title) {
  const roomId = agent.roomId || "room-001";
  let meeting = doc.items.find(item => item.kind === "meeting" && item.status === "active" && item.dayKey === dayKey && item.roomId === roomId);
  if (!meeting) {
    meeting = baseItem(doc, agent, dayKey, {
      id: `meeting-${roomId}-${dayKey}`,
      kind: "meeting",
      title: "Meeting prep",
      roomId,
      agenda: [],
      risks: [],
      decisions: [],
      followUps: [],
      body: "Notes stay on this device. Nothing was emailed.",
    });
    doc.items.push(meeting);
  }
  meeting.agenda = meeting.agenda || [];
  meeting.agenda.push(title);
  const card = addBoardCard(doc, agent, dayKey, `Action: ${title}`, "NEXT", { meetingId: meeting.id });
  meeting.followUps = meeting.followUps || [];
  meeting.followUps.push(card.id);
  meeting.body = `${meeting.agenda.length} agenda line(s). ${meeting.followUps.length} action card(s) on the board. Nothing was emailed.`;
  return { primary: meeting, card, text: meeting.body };
}

export function dailySummary(doc, dayKey) {
  const live = doc.items.filter(item => item.dayKey === dayKey && item.status !== "trashed");
  const invoices = live.filter(item => item.kind === "invoice");
  const quotes = live.filter(item => item.kind === "quote");
  const meetings = live.filter(item => item.kind === "meeting");
  const bills = doc.items.filter(item => item.kind === "bill" && item.status !== "trashed");
  const ledger = summarizeBills(bills, dayKey);
  const columns = Object.fromEntries(COLUMNS.map(column => [column, live.filter(item => item.kind === "task" && item.column === column).length]));
  const invoiceTotals = invoices.map(item => `${item.fields?.number || item.title}: ${item.total} (${item.unpriced || 0} unpriced)`);
  const body = [
    invoices.length ? `Invoices: ${invoiceTotals.join("; ")}.` : "No invoices.",
    quotes.length ? `Quotes: ${quotes.map(item => item.result?.quoteTotal == null ? "shell, no total" : `total ${item.result.quoteTotal}`).join("; ")}.` : "No quotes.",
    `Payables unpaid ${ledger.unpaid}. Float-gap exposure ${ledger.floatGapExposure}. ${ledger.note}`,
    `Board BACKLOG ${columns.BACKLOG}, NEXT ${columns.NEXT}, NOW ${columns.NOW}, DONE ${columns.DONE}.`,
    meetings.length ? `Meetings: ${meetings.map(item => `${(item.followUps || []).length} actions`).join("; ")}.` : "No meeting notes.",
    "Local history only. Nothing was emailed or marked paid by the summary.",
    `Debrief: the office filed ${live.length} cards today. Honest focus blocks on this device: ${doc.honestCompletions || 0}.`,
  ].join("\n");
  return { title: `Daily summary ${dayKey}`, body };
}

export function proposeFeedback(text) {
  const clean = String(text || "").trim().slice(0, 500);
  return `Proposal: save this as the note on the marked spot — “${clean}”. Say accept to keep it, or say what to change. This does not edit the program.`;
}

export function argueFeedback(thread, ownerText, nowIso) {
  const said = String(ownerText || "").trim().slice(0, 500);
  thread.revisions = thread.revisions || [];
  thread.revisions.push({ at: nowIso, text: said, source: "owner", role: "owner" });
  if (/^(yes|accept|do it|ship it|keep it|that's right|thats right)\b/i.test(said)) {
    const prior = [...thread.revisions].reverse().find(row => row.role === "agent");
    thread.status = "accepted";
    thread.acceptedText = prior?.text || said;
    const reply = "Accepted. That revision is saved on this device. The page source was not changed.";
    thread.revisions.push({ at: nowIso, text: reply, source: "local", role: "agent" });
    return { accepted: true, reply };
  }
  const reply = proposeFeedback(said);
  thread.proposal = reply;
  thread.status = "open";
  thread.revisions.push({ at: nowIso, text: reply, source: "local", role: "agent" });
  return { accepted: false, reply };
}

export function observeCommand(doc, action) {
  if (!action) return null;
  doc.observations = doc.observations || {};
  doc.proposals = doc.proposals || [];
  doc.observations[action] = (doc.observations[action] || 0) + 1;
  if (doc.observations[action] < 3) return null;
  if (doc.proposals.some(item => item.action === action && item.status !== "dismissed")) return null;
  const proposal = {
    id: `proposal-${action}-${doc.observations[action]}`,
    action,
    status: "queued",
    title: `Shortcut for ${action}`,
    body: `“${action}” has been asked ${doc.observations[action]} times on this device. Proposed local skill: a one-click shortcut that runs the same local action. Approving stores it here. It does not change the program, the relay, or any other agent.`,
    createdAt: new Date().toISOString(),
  };
  doc.proposals.push(proposal);
  return proposal;
}

export function reviewProposal(doc, id, decision) {
  const proposal = (doc.proposals || []).find(item => item.id === id);
  if (!proposal || proposal.status !== "queued") return { ok: false, error: "That proposal is not waiting." };
  if (decision === "approve") {
    proposal.status = "approved";
    doc.localSkills = doc.localSkills || [];
    doc.localSkills.push({ id: `local-${proposal.action}`, action: proposal.action, name: proposal.title, approvedAt: new Date().toISOString() });
    return { ok: true, proposal };
  }
  if (decision === "dismiss") {
    proposal.status = "dismissed";
    return { ok: true, proposal };
  }
  return { ok: false, error: "Choose approve or dismiss." };
}

function promoteOne(doc, agent) {
  const next = doc.items.find(item => item.kind === "task" && item.status === "active" && item.agentId === agent.id && (item.column === "NEXT" || item.column === "BACKLOG"));
  if (!next) return null;
  return moveCard(next, "NOW");
}

function baseItem(doc, agent, dayKey, fields) {
  return {
    id: fields.id || nextId(doc, fields.kind || "card"),
    status: "active",
    createdAt: new Date().toISOString(),
    dayKey,
    agentId: agent?.id || null,
    agentName: agent?.name || "Office",
    roomId: agent?.roomId || "room-001",
    origin: "schedule",
    sample: false,
    issued: false,
    trashedAt: null,
    ...fields,
  };
}
