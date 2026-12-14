/** Focus sessions stored as timestamps. Pause time is not focus time. */

export const HONEST_MIN_MS = 60 * 1000;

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
