/** Focus sessions stored as timestamps. Pause time is not focus time. */

import { dayKeyFromDate } from "./clock.mjs";

export const HONEST_MIN_MS = 60 * 1000;

export function appendRecipeStep(recipes, kind) {
  const steps = Array.isArray(recipes?.[0]?.steps) ? recipes[0].steps.slice() : [];
  if (kind) steps.push({ kind: String(kind) });
  return [{ steps: steps.slice(-8) }];
}

export function progressFromHonest(honest) {
  const count = Math.max(0, Number(honest) || 0);
  const level = 1 + Math.floor(count / 3);
  return {
    level,
    xp: count * 10,
    unlocks: {
      lamp: level >= 2,
      plant: level >= 3,
    },
  };
}

function shiftDayKey(key, delta) {
  const [year, month, day] = String(key || "").split("-").map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + delta);
  return dayKeyFromDate(date);
}

/** Consecutive local days that contain an honest focus block. A break never counts. */
export function streakFromHistory(history, todayKey) {
  const days = new Set();
  for (const record of history || []) {
    if (!record?.countedForStreak || record.endedAt == null) continue;
    days.add(dayKeyFromDate(new Date(record.endedAt)));
  }
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let previous = "";
  for (const key of sorted) {
    run = previous && shiftDayKey(previous, 1) === key ? run + 1 : 1;
    if (run > best) best = run;
    previous = key;
  }
  let current = 0;
  let cursor = todayKey && days.has(todayKey) ? todayKey : (todayKey ? shiftDayKey(todayKey, -1) : "");
  if (cursor && days.has(cursor)) {
    while (cursor && days.has(cursor)) {
      current += 1;
      cursor = shiftDayKey(cursor, -1);
    }
  }
  return { current, best, days: days.size };
}

export function startFocus(session, { now, minutes = 25, taskTitle = "" }) {
  if (session && (session.status === "running" || session.status === "paused")) {
    return { session, error: "A focus session is already open. Pause, stop, or cancel it first." };
  }
  const planned = Math.max(1, Math.min(180, Number(minutes) || 25));
  return {
    error: null,
    session: {
      id: `focus-${now.toString(36)}`,
      mode: "focus",
      status: "running",
      startedAt: now,
      runningSince: now,
      accumulatedMs: 0,
      plannedMs: planned * 60 * 1000,
      taskTitle: String(taskTitle || "").slice(0, 140),
    },
  };
}

export function elapsedMs(session, now) {
  if (!session) return 0;
  const base = session.accumulatedMs || 0;
  if (session.status === "running" && session.runningSince != null) {
    return base + Math.max(0, now - session.runningSince);
  }
  return base;
}

export function endAt(session) {
  if (!session || session.runningSince == null) return null;
  return session.runningSince + Math.max(0, session.plannedMs - session.accumulatedMs);
}

export function pauseFocus(session, now) {
  if (!session || session.status !== "running") return { session, error: "No running focus session." };
  return {
    error: null,
    session: {
      ...session,
      status: "paused",
      accumulatedMs: elapsedMs(session, now),
      runningSince: null,
    },
  };
}

export function resumeFocus(session, now) {
  if (!session || session.status !== "paused") return { session, error: "No paused focus session." };
  return { error: null, session: { ...session, status: "running", runningSince: now } };
}

export function finishFocus(session, now, { cancelled = false, needsReview = false } = {}) {
  const elapsed = elapsedMs(session, now);
  const honest = session.mode !== "break" && !cancelled && elapsed >= HONEST_MIN_MS;
  return {
    session: null,
    record: {
      id: session.id,
      mode: session.mode,
      taskTitle: session.taskTitle,
      startedAt: session.startedAt,
      endedAt: now,
      elapsedMs: elapsed,
      plannedMs: session.plannedMs,
      cancelled,
      honest,
      needsReview,
      countedForStreak: honest && !needsReview && !cancelled,
    },
  };
}

export function cancelFocus(session, now) {
  if (!session) return { session: null, error: "No focus session.", record: null };
  const done = finishFocus(session, now, { cancelled: true, needsReview: false });
  done.record.honest = false;
  done.record.countedForStreak = false;
  return { ...done, error: null };
}
