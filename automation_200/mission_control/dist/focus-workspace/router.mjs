/** Match a spoken or typed line to the utterance list, then to a local action. */

import { isOnDuty } from "./schedule.mjs";

const STOP = new Set("a an the to of and or for on in my me i it this that is are was be with from at by do please can you your we us our not".split(" "));

const PATTERNS = [
  { re: /\bundo\b/i, action: "trash.undo", station: "trash", skill: null },
  { re: /\b(trash|delete|throw away|discard)\b/i, action: "trash.drop", station: "trash", skill: null },
  { re: /\b(photocop|duplicate|make a copy|copy this|copy it|copy the)\b/i, action: "copy.place", station: "copier", skill: null },
  { re: /\bpause\b.*\b(timer|focus|session)\b|\bpause the timer\b/i, action: "timer.pause", station: "desk", skill: null },
  { re: /\bresume\b.*\b(timer|focus|session)\b|\bresume the timer\b/i, action: "timer.resume", station: "desk", skill: null },
  { re: /\breset the timer\b|\breset timer\b/i, action: "timer.reset", station: "desk", skill: null },
  { re: /\bcancel\b.*\b(session|focus|timer)\b/i, action: "timer.cancel", station: "desk", skill: null },
  { re: /\b(focus|pomodoro)\b|\bstart a \d+ minute\b/i, action: "timer.start", station: "desk", skill: null },
  { re: /\binvoice\b/i, action: "invoice.create", station: "desk", skill: "invoice.create" },
  { re: /\b(quote|markup|margin|kerf|usable length|pieces needed)\b/i, action: "quote.draft", station: "desk", skill: "quote.new_empty" },
  { re: /\b(payable|payables|vendor bill|vendor)\b/i, action: "payables.review", station: "desk", skill: "payables.summary" },
  { re: /\bmeeting\b/i, action: "meeting.prep", station: "whiteboard", skill: "board.move" },
  { re: /\bbackup\b|\bexport\b/i, action: "backup.note", station: "filing", skill: null },
  { re: /\bwho is\b|\bon duty\b|\boffice status\b/i, action: "status.office", station: "whiteboard", skill: null },
  { re: /\binbox\b/i, action: "inbox.check", station: "inbox", skill: null },
  { re: /\badd a task\b|\btask called\b/i, action: "task.create", station: "inbox", skill: null },
  { re: /\b(don't|do not|never).*(sample)|\bsample\b/i, action: "samples.keep_out", station: "desk", skill: null },
];

const LOCAL = new Set(PATTERNS.map(p => p.action));

export function stripWake(text) {
  return String(text || "").replace(/^\s*(hey|ok|okay)\s+(cf|caveman(?:\s+focus)?)\s*[,:]?\s*/i, "").trim();
}

export function tokens(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(word => word && !STOP.has(word) && (word.length > 1 || /\d/.test(word)));
}

export function indexUtterances(utterances) {
  return (utterances || []).map(row => ({ ...row, tokens: tokens(row.text) }));
}

export function scoreUtterance(queryTokens, utteranceTokens, exact) {
  if (exact) return 3;
  if (!queryTokens.length || !utteranceTokens.length) return 0;
  const set = new Set(utteranceTokens);
  let inter = 0;
  for (const token of queryTokens) if (set.has(token)) inter += 1;
  return inter / queryTokens.length + 0.3 * (inter / utteranceTokens.length);
}

export function bestUtterance(query, indexed) {
  const cleaned = stripWake(query);
  const qTokens = tokens(cleaned);
  const norm = cleaned.toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const row of indexed) {
    const exact = row.text.toLowerCase() === norm;
    const score = scoreUtterance(qTokens, row.tokens, exact);
    if (score > bestScore) {
      bestScore = score;
      best = row;
    }
  }
  return { utterance: best, score: bestScore };
}

export function routeCommand(text, context) {
  const cleaned = stripWake(text);
  if (!cleaned) {
    return refuse("Say what you want after Hey CF, or type it. Nothing was changed.");
  }
  const indexed = context.indexed || indexUtterances(context.utterances);
  const match = bestUtterance(cleaned, indexed);
  const pattern = PATTERNS.find(item => item.re.test(cleaned));
  let action = pattern?.action || null;
  let station = pattern?.station || "desk";
  let skill = pattern?.skill || null;
  if (!action && match.utterance && match.score >= 0.72) {
    const mapped = actionFromUtterance(match.utterance, cleaned);
    action = mapped.action;
    station = mapped.station;
    skill = mapped.skill;
  }
  if (!action) {
    const best = match.utterance;
    const detail = best ? ` Closest utterance was ${best.id} (“${best.text}”) at score ${match.score.toFixed(2)}, under 0.72.` : "";
    return refuse(`No local action matched that line.${detail} Nothing was changed.`, match);
  }
  const skillMeta = (context.skills || []).find(item => item.action === action);
  if (skillMeta?.requires_llm && !LOCAL.has(action) && !context.llmConfigured) {
    return refuse(`Matched ${match.utterance?.id || "a request"} but ${skillMeta.name} needs an LLM. None is configured, so no reply was invented.`, match);
  }
  const agent = pickAgent(context, skill, cleaned);
  const params = paramsFrom(cleaned);
  return {
    ok: true,
    query: cleaned,
    action,
    station,
    skill,
    agent,
    utterance: match.score >= 0.45 ? match.utterance : null,
    score: match.score,
    params,
    reason: "",
  };
}

export function pickAgent(context, skill) {
  const agents = context.agents || [];
  const minute = context.minute ?? 0;
  const lifecycle = context.lifecycle || {};
  const holds = context.holds || {};
  const memory = context.memory || {};
  const skilled = skill ? agents.filter(agent => agent.skillActions?.includes(skill)) : agents;
  const pool = skilled.length ? skilled : agents;
  const running = pool.filter(agent => !holds[agent.id] && lifecycle[agent.id] !== "stopped" && lifecycle[agent.id] !== "quarantined");
  const duty = running.filter(agent => isOnDuty(agent.shift, minute));
  const ranked = (duty.length ? duty : running.length ? running : pool).slice().sort((a, b) => load(memory, a) - load(memory, b));
  const choice = ranked[0] || null;
  if (!choice) return null;
  const cap = choice.independence?.budget?.daily_request_limit ?? 200;
  if (load(memory, choice) >= cap) {
    const other = ranked.find(agent => load(memory, agent) < (agent.independence?.budget?.daily_request_limit ?? 200));
    return other || choice;
  }
  return choice;
}

function actionFromUtterance(utterance, text) {
  const intent = utterance.intent || "";
  if (intent.startsWith("timer.start")) return { action: "timer.start", station: "desk", skill: null };
  if (intent === "timer.pause") return { action: "timer.pause", station: "desk", skill: null };
  if (intent === "timer.resume") return { action: "timer.resume", station: "desk", skill: null };
  if (intent === "timer.reset" || intent === "timer.cancel") return { action: intent === "timer.cancel" ? "timer.cancel" : "timer.reset", station: "desk", skill: null };
  if (intent.startsWith("trash")) return { action: intent === "trash.undo" ? "trash.undo" : "trash.drop", station: "trash", skill: null };
  if (intent.startsWith("copy")) return { action: "copy.place", station: "copier", skill: null };
  if (intent.startsWith("task.create")) return { action: "task.create", station: "inbox", skill: null };
  if (intent === "business" || utterance.category === "business") {
    if (/invoice/i.test(text) || /invoice/i.test(utterance.text)) return { action: "invoice.create", station: "desk", skill: "invoice.create" };
    if (/quote|markup|margin/i.test(utterance.text)) return { action: "quote.draft", station: "desk", skill: "quote.new_empty" };
    if (/payable|vendor/i.test(utterance.text)) return { action: "payables.review", station: "desk", skill: "payables.summary" };
    if (/meeting/i.test(utterance.text)) return { action: "meeting.prep", station: "whiteboard", skill: "board.move" };
    if (/sample/i.test(utterance.text)) return { action: "samples.keep_out", station: "desk", skill: null };
    return { action: "business.note", station: "desk", skill: null };
  }
  return { action: "business.note", station: "desk", skill: null };
}

function paramsFrom(query) {
  const params = {};
  const mins = query.match(/(\d+)\s*minute/);
  if (mins) params.minutes = Math.max(1, Math.min(180, Number(mins[1])));
  const called = query.match(/\bcalled\s+(.+)$/i);
  if (called) params.taskTitle = called[1].trim().slice(0, 120);
  const pieces = query.match(/pieces needed(?: to| is|:)?\s+(\d+)/i);
  if (pieces) params.piecesNeeded = Number(pieces[1]);
  const usable = query.match(/usable length(?: is|:)?\s+([0-9.]+)/i);
  if (usable) params.usableLength = Number(usable[1]);
  const piece = query.match(/piece length(?: is|:)?\s+([0-9.]+)/i);
  if (piece) params.pieceLength = Number(piece[1]);
  const markup = query.match(/markup to\s+(\d+)/i);
  if (markup) params.markupPct = Number(markup[1]);
  const labor = query.match(/labor is\s+(\d+)\s*hour/i);
  if (labor) params.laborHours = Number(labor[1]);
  return params;
}

function load(memory, agent) {
  const ns = agent.independence?.memory_namespace;
  return memory[ns]?.requests || 0;
}

function refuse(reason, match) {
  return {
    ok: false,
    action: null,
    station: null,
    skill: null,
    agent: null,
    utterance: match?.utterance || null,
    score: match?.score || 0,
    params: {},
    reason,
    query: "",
  };
}
