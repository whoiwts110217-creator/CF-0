/** One calendar day of work, rebuilt from the task library and a seed. */

import { hashSeed, mulberry32 } from "./clock.mjs";

export const WINDOWS = {
  day: [[8 * 60, 17 * 60]],
  swing: [[14 * 60, 23 * 60]],
  night: [[0, 8 * 60], [22 * 60, 24 * 60]],
};

const SCRIPTS = {
  day: [
    { id: "beat-arrive" },
    { id: "beat-inbox" },
    { id: "beat-coffee" },
    { flex: true, until: 9 * 60 },
    { id: "beat-standup", at: 9 * 60 },
    { flex: true, until: 12 * 60 },
    { id: "beat-lunch" },
    { flex: true, until: 15 * 60 + 30 },
    { id: "beat-print" },
    { flex: true, until: 16 * 60 + 20 },
    { id: "beat-report" },
    { id: "beat-handoff" },
  ],
  swing: [
    { id: "beat-arrive" },
    { id: "beat-inbox" },
    { flex: true, until: 16 * 60 + 30 },
    { id: "beat-coffee" },
    { flex: true, until: 18 * 60 },
    { id: "beat-lunch" },
    { flex: true, until: 21 * 60 + 30 },
    { id: "beat-report" },
    { id: "beat-handoff" },
  ],
  nightMorning: [
    { id: "beat-monitor" },
    { id: "beat-research" },
    { flex: true, until: 5 * 60 },
    { id: "beat-backup" },
    { flex: true, until: 6 * 60 + 40 },
    { id: "beat-report" },
    { id: "beat-handoff" },
  ],
  nightEvening: [
    { id: "beat-arrive" },
    { id: "beat-inbox" },
    { id: "beat-overnight" },
    { id: "beat-backup" },
    { flex: true, until: 24 * 60 },
  ],
};

export function isOnDuty(shift, minute) {
  const m = norm(minute);
  return (WINDOWS[shift] || []).some(([a, b]) => m >= a && m < b);
}

export function upcomingAgenda(plan, agents, minute, span = 120) {
  const now = ((Number(minute) % 1440) + 1440) % 1440;
  const lines = [];
  for (const agent of agents || []) {
    const blocks = plan?.plans?.[agent.id]?.blocks || [];
    const next = blocks.find(block => block.end > now && block.start < now + span);
    if (!next) continue;
    const hh = String(Math.floor(next.start / 60)).padStart(2, "0");
    const mm = String(next.start % 60).padStart(2, "0");
    const who = String(agent.name || "").split(" ").slice(-1)[0] || "Crew";
    lines.push(`${hh}:${mm} ${who} · ${next.title}`);
  }
  return lines.slice(0, 6);
}

export function blockAt(blocks, minute) {
  const m = norm(minute);
  return (blocks || []).find(block => m >= block.start && m < block.end) || null;
}

export function buildDayPlan({ agents, library, dayKey, seed }) {
  const byId = new Map(library.map(task => [task.id, task]));
  const flex = library.filter(task => !task.beat);
  const plans = {};
  for (const agent of agents) {
    const rng = mulberry32(hashSeed(`${dayKey}:${seed}:${agent.id}`));
    let blocks = [];
    if (agent.shift === "night") {
      blocks = blocks.concat(fillWindow(agent, flex, byId, rng, 0, 8 * 60, SCRIPTS.nightMorning, dayKey));
      blocks = blocks.concat(fillWindow(agent, flex, byId, rng, 22 * 60, 24 * 60, SCRIPTS.nightEvening, dayKey));
    } else if (agent.shift === "swing") {
      blocks = fillWindow(agent, flex, byId, rng, 14 * 60, 23 * 60, SCRIPTS.swing, dayKey);
    } else {
      blocks = fillWindow(agent, flex, byId, rng, 8 * 60, 17 * 60, SCRIPTS.day, dayKey);
    }
    plans[agent.id] = { shift: agent.shift, blocks };
  }
  return { dayKey, seed, plans };
}

export function insertInterrupt(blocks, { atMinute, durationMin, station, title, action }) {
  const at = norm(atMinute);
  const dur = Math.max(1, durationMin || 8);
  const idx = blocks.findIndex(block => at >= block.start && at < block.end);
  const loose = {
    id: `interrupt:${at}:${action}`,
    templateId: "voice",
    title,
    category: "voice",
    station,
    start: at,
    end: Math.min(at + dur, 24 * 60),
    windowStart: at,
    windowEnd: Math.min(at + dur, 24 * 60),
    output: null,
    interrupt: true,
    skipEmit: true,
    resume: false,
    action,
  };
  if (idx < 0) return blocks.concat(loose).sort((a, b) => a.start - b.start);
  const cur = blocks[idx];
  const interruptEnd = Math.min(at + dur, cur.windowEnd);
  const actual = Math.max(1, interruptEnd - at);
  const pieces = [];
  if (at - cur.start >= 2) pieces.push({ ...cur, id: `${cur.id}:before`, end: at });
  pieces.push({ ...loose, end: interruptEnd, windowStart: cur.windowStart, windowEnd: cur.windowEnd });
  const remain = cur.end - at;
  if (remain >= 2) {
    pieces.push({
      ...cur,
      id: `${cur.id}:resume`,
      start: at + actual,
      end: Math.min(at + actual + remain, cur.windowEnd),
      resume: true,
    });
  }
  const rest = blocks.slice(idx + 1).map(block => {
    if (block.windowStart !== cur.windowStart) return block;
    const start = block.start + actual;
    if (start >= cur.windowEnd) return null;
    return { ...block, start, end: Math.min(block.end + actual, cur.windowEnd) };
  }).filter(Boolean);
  return blocks.slice(0, idx).concat(pieces, rest);
}

function fillWindow(agent, flex, byId, rng, windowStart, windowEnd, script, dayKey) {
  const blocks = [];
  let t = windowStart;
  const recent = [];

  function push(template, start, dur, extra = {}) {
    const end = Math.min(windowEnd, start + dur);
    if (end - start < 4) return;
    blocks.push({
      id: `${dayKey}:${agent.id}:${template.id}:${start}`,
      templateId: template.id,
      title: template.title,
      category: template.category,
      station: template.station,
      start,
      end,
      windowStart,
      windowEnd,
      output: template.output,
      interrupt: false,
      skipEmit: false,
      resume: false,
      ...extra,
    });
    t = end;
    recent.push(template.id);
    if (recent.length > 4) recent.shift();
  }

  function fillFlex(until) {
    const limit = Math.min(until, windowEnd);
    let guard = 0;
    while (t + 8 <= limit && guard < 16) {
      guard += 1;
      const template = pickTemplate(agent, flex, rng, recent);
      if (!template) break;
      const room = limit - t;
      const jitter = 0.85 + rng() * 0.3;
      let dur = Math.round((template.durationMin || 15) * jitter);
      dur = Math.min(Math.max(dur, 8), 40, room);
      if (dur < 8 || dur > room) break;
      push(template, t, dur);
    }
    if (limit - t > 0 && limit - t < 8 && blocks.length && blocks[blocks.length - 1].windowStart === windowStart) {
      const last = blocks[blocks.length - 1];
      if (last.end <= limit) last.end = limit;
      t = limit;
    }
  }

  for (const beat of script) {
    if (t >= windowEnd - 1) break;
    if (beat.flex) {
      fillFlex(beat.until);
      continue;
    }
    const template = byId.get(beat.id);
    if (!template) continue;
    if (beat.at != null && t < beat.at) {
      fillFlex(beat.at);
      t = Math.max(t, beat.at);
    }
    const dur = Math.min(template.durationMin, windowEnd - t);
    if (dur >= 4) push(template, t, dur);
  }
  if (blocks.length && windowEnd - blocks[blocks.length - 1].end > 0) {
    blocks[blocks.length - 1].end = windowEnd;
  }
  return blocks;
}

function pickTemplate(agent, flex, rng, recent) {
  const fits = flex.filter(task => shiftOk(task, agent) && skillOk(task, agent) && !recent.includes(task.id));
  const pool = fits.length ? fits : flex.filter(task => shiftOk(task, agent) && !task.skills?.length);
  if (!pool.length) return flex.find(task => !task.skills?.length) || null;
  const special = pool.filter(task => task.skills?.length);
  const generic = pool.filter(task => !task.skills?.length);
  const bag = special.length && rng() < 0.72 ? special : (generic.length ? generic : pool);
  return bag[Math.floor(rng() * bag.length)];
}

function shiftOk(task, agent) {
  return !task.shifts?.length || task.shifts.includes(agent.shift);
}

function skillOk(task, agent) {
  return !task.skills?.length || task.skills.some(action => agent.skillActions.includes(action));
}

function norm(minute) {
  return ((minute % 1440) + 1440) % 1440;
}
