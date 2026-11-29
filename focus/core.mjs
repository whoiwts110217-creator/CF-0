// Caveman Focus workspace model. Pure data: no DOM, network, or storage.
// Timestamps are milliseconds. Calendar dates are local YYYY-MM-DD strings.

export const SCHEMA = "cf.focus.workspace.v1";
export const STORAGE_KEY = "cf_focus_workspace_v1";

export const MODES = ["focus", "short", "long"];
export const PRIORITIES = ["low", "medium", "high"];
export const FILTERS = ["all", "active", "completed", "today", "upcoming", "high"];
export const SORTS = ["manual", "due", "priority", "title", "updated"];
export const THEMES = ["light", "dark", "system"];
export const DENSITIES = ["comfortable", "compact"];
export const ACCENTS = ["forest", "olive", "clay", "sea", "amber", "plum"];
export const AMBIENTS = ["none", "rain", "forest", "cafe", "white"];
export const PROJECT_COLORS = ["olive", "clay", "sea", "amber", "plum", "slate"];
export const BLOCK_KINDS = ["focus", "break", "task"];

export const LIMITS = Object.freeze({
  focusMinutes: [1, 180],
  shortBreakMinutes: [1, 60],
  longBreakMinutes: [1, 120],
  longBreakEvery: [2, 12],
  dailyGoalMinutes: [5, 720],
  title: 160,
  description: 4000,
  tag: 32,
  tags: 12,
  noteTitle: 120,
  noteBody: 20000,
  projectName: 80,
  projectDescription: 2000,
  estimatedSessions: [1, 48],
  subtaskTitle: 160,
  subtasks: 20,
  tasks: 500,
  projects: 40,
  notes: 200,
  sessions: 1000,
  notifications: 80,
  blocks: 200,
});

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function localDate(ms) {
  const d = new Date(ms);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

export function localMinutes(ms) {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
}

export function timestamp(year, month, day, hour = 12, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

export function addDays(date, days) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(year, month - 1, day + days);
  return localDate(next.getTime());
}

export function cleanText(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/\u0000/g, "").slice(0, max);
}

export function cleanLine(value, max) {
  return cleanText(value, max).replace(/[\r\n]+/g, " ").trim();
}

function clampInt(value, min, max, fallback) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function choice(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function validDate(value) {
  if (!value) return "";
  if (typeof value !== "string" || !DATE_RE.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return value;
}

function validTime(value) {
  if (!value) return "";
  return typeof value === "string" && TIME_RE.test(value) ? value : null;
}

export function defaultSettings() {
  return {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    longBreakEvery: 4,
    autoStartBreaks: false,
    autoStartFocus: false,
    confirmReset: true,
    completionSound: true,
    breakReminders: true,
    sessionReminders: true,
    taskReminders: true,
    theme: "light",
    weekStartsOn: 1,
    dailyGoalMinutes: 100,
    accent: "forest",
    density: "comfortable",
    reducedMotion: "system",
    quietHoursEnabled: false,
    quietStart: "22:00",
    quietEnd: "07:00",
    ambient: "none",
    ambientVolume: 0.4,
  };
}

export function modeDurationMs(settings, mode) {
  const minutes = mode === "short" ? settings.shortBreakMinutes
    : mode === "long" ? settings.longBreakMinutes
      : settings.focusMinutes;
  return minutes * 60 * 1000;
}

export function modeLabel(mode) {
  if (mode === "short") return "Short break";
  if (mode === "long") return "Long break";
  return "Focus";
}

function blankTimer(settings, mode = "focus", activeTaskId = "", cycle = 0) {
  const plannedMs = modeDurationMs(settings, mode);
  return {
    mode,
    status: "idle",
    plannedMs,
    remainingMs: plannedMs,
    endsAt: null,
    startedAt: null,
    segmentStartedAt: null,
    activeTaskId: activeTaskId || "",
    focusSessionsInCycle: cycle,
    awaitingChoice: false,
    prompt: null,
    finishedMode: null,
  };
}

export function createWorkspace(now = Date.now()) {
  const settings = defaultSettings();
  return {
    schema: SCHEMA,
    settings,
    projects: [],
    tasks: [],
    notes: [],
    sessions: [],
    notifications: [],
    blocks: [],
    timer: blankTimer(settings),
    updatedAt: now,
  };
}

function touch(state, now) {
  return { ...state, updatedAt: now };
}

function makeContext(ctx, now) {
  let n = 0;
  return {
    now,
    id(prefix) {
      n += 1;
      if (ctx && typeof ctx.id === "function") return ctx.id(prefix, n);
      return `${prefix}-${now.toString(36)}-${n}`;
    },
  };
}

export function timerRemaining(timer, now) {
  if (!timer) return 0;
  if (timer.status === "running" && typeof timer.endsAt === "number") {
    return Math.max(0, timer.endsAt - now);
  }
  return Math.max(0, Number(timer.remainingMs) || 0);
}

export function elapsedMs(timer, now) {
  if (!timer || timer.status === "idle" || timer.status === "finished") return 0;
  return Math.max(0, (Number(timer.plannedMs) || 0) - timerRemaining(timer, now));
}

export function progressRatio(timer, now) {
  const planned = Number(timer?.plannedMs) || 0;
  if (planned <= 0) return 0;
  return Math.min(1, Math.max(0, 1 - timerRemaining(timer, now) / planned));
}

export function formatClock(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000 - 1e-9));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`;
  return `${pad(minutes)}:${pad(secs)}`;
}

export function formatMinutes(total) {
  const minutes = Math.max(0, Math.round(total));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) return `${minutes} min`;
  if (rest === 0) return `${hours} h`;
  return `${hours} h ${rest} min`;
}

function projectOf(state, taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  return task?.projectId || "";
}

function addSession(state, session) {
  return { ...state, sessions: [session, ...state.sessions].slice(0, LIMITS.sessions) };
}

function notify(state, notice) {
  if (state.notifications.some((item) => item.ref && item.ref === notice.ref)) return state;
  return {
    ...state,
    notifications: [notice, ...state.notifications].slice(0, LIMITS.notifications),
  };
}

function nextAfter(timer, settings) {
  if (timer.mode !== "focus") {
    return { nextMode: "focus", cycle: timer.focusSessionsInCycle };
  }
  const cycle = timer.focusSessionsInCycle + 1;
  const nextMode = cycle >= settings.longBreakEvery ? "long" : "short";
  return { nextMode, cycle };
}

function arm(settings, mode, activeTaskId, cycle, status = "idle") {
  const timer = blankTimer(settings, mode, activeTaskId, cycle);
  timer.status = status;
  if (status === "finished") timer.remainingMs = 0;
  return timer;
}

function finishRunning(state, endedAt, ctx) {
  const timer = state.timer;
  const session = {
    id: ctx.id("session"),
    mode: timer.mode,
    taskId: timer.activeTaskId || "",
    projectId: projectOf(state, timer.activeTaskId),
    startedAt: timer.startedAt || endedAt - timer.plannedMs,
    endedAt,
    durationMs: timer.plannedMs,
    status: "completed",
    note: "",
  };
  let next = addSession(state, session);
  if (timer.mode === "focus" && timer.activeTaskId) {
    next = {
      ...next,
      tasks: next.tasks.map((task) => task.id === timer.activeTaskId
        ? { ...task, completedSessions: task.completedSessions + 1, updatedAt: endedAt }
        : task),
    };
  }
  const transition = nextAfter(timer, next.settings);
  const prompt = timer.mode === "focus" ? "focus-end" : "break-end";
  const auto = timer.mode === "focus" ? next.settings.autoStartBreaks : next.settings.autoStartFocus;
  const kind = timer.mode === "focus" ? "session-complete" : "break-complete";
  const title = timer.mode === "focus" ? "Focus session complete" : `${modeLabel(timer.mode)} complete`;
  next = notify(next, {
    id: ctx.id("notice"),
    kind,
    ref: `session:${session.id}`,
    title,
    body: session.taskId ? "The period is recorded on the selected task." : "The period is recorded.",
    createdAt: endedAt,
    read: false,
  });
  next = {
    ...next,
    timer: {
      ...arm(next.settings, transition.nextMode, timer.activeTaskId, transition.cycle, auto ? "idle" : "finished"),
      awaitingChoice: !auto,
      prompt: auto ? null : prompt,
      finishedMode: timer.mode,
    },
  };
  const event = {
    type: "completed",
    mode: timer.mode,
    sessionId: session.id,
    nextMode: transition.nextMode,
    autoStarted: auto,
  };
  if (auto) {
    const started = startTimer(next, endedAt, ctx);
    return { state: started.state, event: { ...event, autoStarted: true } };
  }
  return { state: touch(next, endedAt), event };
}

export function reconcile(state, now, ctx) {
  const context = makeContext(ctx, now);
  if (state.timer.status === "running" && typeof state.timer.endsAt === "number" && now >= state.timer.endsAt) {
    return finishRunning(state, state.timer.endsAt, context);
  }
  return { state, event: null };
}

export function startTimer(state, now, ctx) {
  const context = makeContext(ctx, now);
  if (state.timer.status === "running") return { ok: true, state, event: null };
  if (state.timer.awaitingChoice) return { ok: false, error: "awaiting-choice", state };
  const paused = state.timer.status === "paused";
  const plannedMs = paused ? state.timer.plannedMs : modeDurationMs(state.settings, state.timer.mode);
  const remainingMs = paused ? state.timer.remainingMs : plannedMs;
  let cycle = state.timer.focusSessionsInCycle;
  if (!paused && state.timer.mode === "long") cycle = 0;
  const timer = {
    ...state.timer,
    status: "running",
    plannedMs,
    remainingMs,
    endsAt: now + remainingMs,
    startedAt: paused ? (state.timer.startedAt || now) : now,
    segmentStartedAt: paused ? (state.timer.segmentStartedAt || now) : now,
    focusSessionsInCycle: cycle,
    awaitingChoice: false,
    prompt: null,
    finishedMode: null,
  };
  return {
    ok: true,
    state: touch({ ...state, timer }, now),
    event: { type: paused ? "resumed" : "started", mode: timer.mode },
  };
}

export function pauseTimer(state, now, ctx) {
  if (state.timer.status !== "running") return { ok: false, error: "not-running", state };
  if (now >= state.timer.endsAt) return { ...reconcile(state, now, ctx), ok: true };
  const remainingMs = Math.max(0, state.timer.endsAt - now);
  const timer = { ...state.timer, status: "paused", remainingMs, endsAt: null };
  return { ok: true, state: touch({ ...state, timer }, now), event: { type: "paused", mode: timer.mode } };
}

export function resetTimer(state, now) {
  const plannedMs = modeDurationMs(state.settings, state.timer.mode);
  const timer = {
    ...state.timer,
    status: "idle",
    plannedMs,
    remainingMs: plannedMs,
    endsAt: null,
    startedAt: null,
    segmentStartedAt: null,
    awaitingChoice: false,
    prompt: null,
    finishedMode: null,
  };
  return touch({ ...state, timer }, now);
}

function recordStopped(state, now, ctx) {
  const elapsed = elapsedMs(state.timer, now);
  if (elapsed < 1000 || (state.timer.status !== "running" && state.timer.status !== "paused")) {
    return { state, recorded: false };
  }
  const session = {
    id: ctx.id("session"),
    mode: state.timer.mode,
    taskId: state.timer.activeTaskId || "",
    projectId: projectOf(state, state.timer.activeTaskId),
    startedAt: state.timer.startedAt || now - elapsed,
    endedAt: now,
    durationMs: elapsed,
    status: "stopped",
    note: "",
  };
  return { state: addSession(state, session), recorded: true };
}

export function discardTimer(state, now, ctx) {
  const context = makeContext(ctx, now);
  const stopped = recordStopped(state, now, context);
  return { state: resetTimer(stopped.state, now), recorded: stopped.recorded, event: { type: "discarded" } };
}

export function skipTimer(state, now, ctx) {
  const context = makeContext(ctx, now);
  if (state.timer.status !== "running" && state.timer.status !== "paused") {
    return { ok: false, error: "not-active", state };
  }
  const stopped = recordStopped(state, now, context);
  const from = state.timer.mode;
  const nextMode = from === "focus" ? "short" : "focus";
  let next = resetTimer(stopped.state, now);
  next = {
    ...next,
    timer: { ...arm(next.settings, nextMode, state.timer.activeTaskId, state.timer.focusSessionsInCycle), status: "idle" },
  };
  const auto = nextMode === "focus" ? next.settings.autoStartFocus : next.settings.autoStartBreaks;
  if (auto) next = startTimer(next, now, context).state;
  return { ok: true, state: next, recorded: stopped.recorded, event: { type: "skipped", mode: from, nextMode } };
}

export function switchMode(state, mode, now) {
  if (!MODES.includes(mode)) return { ok: false, error: "mode", state };
  if (state.timer.status === "running" || state.timer.status === "paused") {
    return { ok: false, error: "active", state };
  }
  return {
    ok: true,
    state: touch({
      ...state,
      timer: { ...arm(state.settings, mode, state.timer.activeTaskId, state.timer.focusSessionsInCycle), status: "idle" },
    }, now),
  };
}

export function chooseNext(state, choice, now, ctx) {
  if (!state.timer.awaitingChoice) return { ok: false, error: "not-finished", state };
  const context = makeContext(ctx, now);
  const taskId = state.timer.activeTaskId;
  const cycle = state.timer.focusSessionsInCycle;
  const recommended = state.timer.mode;
  let mode = recommended;
  let start = false;
  if (choice === "stop") {
    mode = state.timer.finishedMode === "focus" ? recommended : "focus";
    start = false;
  } else if (choice === "break") {
    mode = state.timer.finishedMode === "focus" ? recommended : state.timer.finishedMode || "short";
    start = true;
  } else if (choice === "focus" || choice === "again") {
    mode = "focus";
    start = true;
  } else if (choice === "extend") {
    mode = state.timer.finishedMode === "focus" ? "short" : (state.timer.finishedMode || "short");
    start = true;
  } else {
    return { ok: false, error: "choice", state };
  }
  let next = touch({
    ...state,
    timer: { ...arm(state.settings, mode, taskId, cycle), status: "idle" },
  }, now);
  if (start) next = startTimer(next, now, context).state;
  return { ok: true, state: next, event: { type: "choice", choice, mode } };
}

export function setActiveTask(state, taskId, now) {
  const id = taskId || "";
  if (id && !state.tasks.some((task) => task.id === id)) return { ok: false, error: "missing-task", state };
  return { ok: true, state: touch({ ...state, timer: { ...state.timer, activeTaskId: id } }, now) };
}

export function setSessionNote(state, sessionId, note, now) {
  const body = cleanText(note, 2000);
  const sessions = state.sessions.map((session) => session.id === sessionId ? { ...session, note: body } : session);
  return touch({ ...state, sessions }, now);
}

export function deleteSession(state, sessionId, now) {
  const session = state.sessions.find((item) => item.id === sessionId);
  if (!session) return state;
  let tasks = state.tasks;
  if (session.status === "completed" && session.mode === "focus" && session.taskId) {
    tasks = tasks.map((task) => task.id === session.taskId
      ? { ...task, completedSessions: Math.max(0, task.completedSessions - 1), updatedAt: now }
      : task);
  }
  return touch({
    ...state,
    tasks,
    sessions: state.sessions.filter((item) => item.id !== sessionId),
  }, now);
}

export function parseTags(input) {
  const raw = Array.isArray(input) ? input : String(input ?? "").split(",");
  const tags = [];
  const seen = new Set();
  for (const item of raw) {
    const tag = cleanLine(String(item), LIMITS.tag);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= LIMITS.tags) break;
  }
  return tags;
}

function taskErrors(input, state, editingId) {
  const errors = {};
  const title = cleanLine(input.title, LIMITS.title);
  if (!title) errors.title = "Enter a task title.";
  const description = cleanText(input.description ?? "", LIMITS.description);
  if ((input.description ?? "").replace(/\u0000/g, "").length > LIMITS.description) {
    errors.description = `Description must be ${LIMITS.description} characters or fewer.`;
  }
  const dueDate = validDate(input.dueDate || "");
  const dueTime = validTime(input.dueTime || "");
  if (dueDate === null) errors.dueDate = "Use a real date.";
  if (dueTime === null) errors.dueTime = "Use a time like 09:30.";
  if (dueTime && !dueDate) errors.dueTime = "Add a due date before setting a time.";
  if (!PRIORITIES.includes(input.priority || "medium")) errors.priority = "Choose low, medium, or high priority.";
  const estimate = Number(input.estimatedSessions);
  if (!Number.isInteger(estimate) || estimate < LIMITS.estimatedSessions[0] || estimate > LIMITS.estimatedSessions[1]) {
    errors.estimatedSessions = `Estimated sessions must be ${LIMITS.estimatedSessions[0]}–${LIMITS.estimatedSessions[1]}.`;
  }
  if (input.projectId && !state.projects.some((project) => project.id === input.projectId && !project.archived)) {
    errors.projectId = "Choose an open project.";
  }
  if (!editingId && state.tasks.length >= LIMITS.tasks) errors.title = "The task list is full.";
  return { errors, title, description, dueDate: dueDate || "", dueTime: dueTime || "" };
}

function normalizeSubtasks(input, ctx, now) {
  const list = Array.isArray(input) ? input.slice(0, LIMITS.subtasks) : [];
  return list.map((item) => ({
    id: item.id || ctx.id("sub"),
    title: cleanLine(item.title, LIMITS.subtaskTitle),
    done: item.done === true,
    updatedAt: now,
  })).filter((item) => item.title);
}

export function addTask(state, input, now, ctx) {
  const context = makeContext(ctx, now);
  const checked = taskErrors(input, state);
  if (Object.keys(checked.errors).length) return { ok: false, errors: checked.errors, state };
  const order = state.tasks.reduce((min, task) => Math.min(min, task.order), 0) - 1;
  const task = {
    id: context.id("task"),
    title: checked.title,
    description: checked.description.trim(),
    dueDate: checked.dueDate,
    dueTime: checked.dueTime,
    priority: input.priority || "medium",
    projectId: input.projectId || "",
    tags: parseTags(input.tags),
    estimatedSessions: Number(input.estimatedSessions),
    completedSessions: 0,
    status: "active",
    order,
    subtasks: normalizeSubtasks(input.subtasks, context, now),
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
  return { ok: true, errors: {}, task, state: touch({ ...state, tasks: [task, ...state.tasks] }, now) };
}

export function updateTask(state, id, input, now, ctx) {
  const current = state.tasks.find((task) => task.id === id);
  if (!current) return { ok: false, errors: { title: "That task is no longer here." }, state };
  const context = makeContext(ctx, now);
  const checked = taskErrors({ ...current, ...input, estimatedSessions: input.estimatedSessions ?? current.estimatedSessions }, state, id);
  if (Object.keys(checked.errors).length) return { ok: false, errors: checked.errors, state };
  const tasks = state.tasks.map((task) => task.id !== id ? task : {
    ...task,
    title: checked.title,
    description: checked.description.trim(),
    dueDate: checked.dueDate,
    dueTime: checked.dueTime,
    priority: input.priority || task.priority,
    projectId: input.projectId ?? task.projectId,
    tags: input.tags === undefined ? task.tags : parseTags(input.tags),
    estimatedSessions: Number(input.estimatedSessions ?? task.estimatedSessions),
    subtasks: input.subtasks === undefined ? task.subtasks : normalizeSubtasks(input.subtasks, context, now),
    updatedAt: now,
  });
  return { ok: true, errors: {}, state: touch({ ...state, tasks }, now) };
}

export function completeTask(state, id, now) {
  const tasks = state.tasks.map((task) => task.id === id && task.status !== "completed"
    ? { ...task, status: "completed", completedAt: now, updatedAt: now }
    : task);
  return touch({ ...state, tasks }, now);
}

export function reopenTask(state, id, now) {
  const tasks = state.tasks.map((task) => task.id === id
    ? { ...task, status: "active", completedAt: null, updatedAt: now }
    : task);
  return touch({ ...state, tasks }, now);
}

export function postponeTask(state, id, now) {
  const today = localDate(now);
  const tasks = state.tasks.map((task) => {
    if (task.id !== id) return task;
    const base = task.dueDate && task.dueDate > today ? task.dueDate : today;
    return { ...task, dueDate: addDays(base, 1), updatedAt: now };
  });
  return touch({ ...state, tasks }, now);
}

export function deleteTask(state, id, now) {
  return touch({
    ...state,
    tasks: state.tasks.filter((task) => task.id !== id),
    notes: state.notes.map((note) => note.taskId === id ? { ...note, taskId: "" } : note),
    timer: state.timer.activeTaskId === id ? { ...state.timer, activeTaskId: "" } : state.timer,
  }, now);
}

export function duplicateTask(state, id, now, ctx) {
  const current = state.tasks.find((task) => task.id === id);
  if (!current) return { ok: false, error: "missing-task", state };
  if (state.tasks.length >= LIMITS.tasks) return { ok: false, error: "full", state };
  const context = makeContext(ctx, now);
  const copy = {
    ...structuredClone(current),
    id: context.id("task"),
    title: cleanLine(`${current.title} copy`, LIMITS.title),
    status: "active",
    completedSessions: 0,
    completedAt: null,
    order: state.tasks.reduce((min, task) => Math.min(min, task.order), 0) - 1,
    subtasks: current.subtasks.map((sub) => ({ ...sub, id: context.id("sub"), done: false })),
    createdAt: now,
    updatedAt: now,
  };
  return { ok: true, task: copy, state: touch({ ...state, tasks: [copy, ...state.tasks] }, now) };
}

export function reorderTasks(state, orderedIds, now) {
  const tasks = state.tasks.map((task) => {
    const index = orderedIds.indexOf(task.id);
    return index === -1 ? task : { ...task, order: index + 1, updatedAt: now };
  });
  return touch({ ...state, tasks }, now);
}

export function moveTask(state, id, direction, visibleIds, now) {
  const ids = visibleIds.slice();
  const index = ids.indexOf(id);
  const target = index + (direction === "up" ? -1 : 1);
  if (index < 0 || target < 0 || target >= ids.length) return state;
  const moving = state.tasks.find((task) => task.id === id);
  const other = state.tasks.find((task) => task.id === ids[target]);
  if (!moving || !other) return state;
  if (moving.order === other.order) {
    const ranked = sortTasks(state.tasks.filter((task) => ids.includes(task.id)), "manual");
    const rebased = state.tasks.map((task) => {
      const place = ranked.findIndex((item) => item.id === task.id);
      return place === -1 ? task : { ...task, order: (place + 1) * 10 };
    });
    return moveTask({ ...state, tasks: rebased }, id, direction, visibleIds, now);
  }
  const tasks = state.tasks.map((task) => {
    if (task.id === moving.id) return { ...task, order: other.order, updatedAt: now };
    if (task.id === other.id) return { ...task, order: moving.order, updatedAt: now };
    return task;
  });
  return touch({ ...state, tasks }, now);
}

export function toggleSubtask(state, taskId, subtaskId, now) {
  const tasks = state.tasks.map((task) => task.id !== taskId ? task : {
    ...task,
    updatedAt: now,
    subtasks: task.subtasks.map((sub) => sub.id === subtaskId ? { ...sub, done: !sub.done } : sub),
  });
  return touch({ ...state, tasks }, now);
}

export function addSubtask(state, taskId, title, now, ctx) {
  const context = makeContext(ctx, now);
  const label = cleanLine(title, LIMITS.subtaskTitle);
  if (!label) return { ok: false, error: "title", state };
  const current = state.tasks.find((task) => task.id === taskId);
  if (!current) return { ok: false, error: "missing-task", state };
  if (current.subtasks.length >= LIMITS.subtasks) return { ok: false, error: "full", state };
  const tasks = state.tasks.map((task) => {
    if (task.id !== taskId) return task;
    return {
      ...task,
      updatedAt: now,
      subtasks: [...task.subtasks, { id: context.id("sub"), title: label, done: false }],
    };
  });
  return { ok: true, state: touch({ ...state, tasks }, now) };
}

function dueKey(task) {
  if (!task.dueDate) return "9999-99-99T99:99";
  return `${task.dueDate}T${task.dueTime || "99:99"}`;
}

export function sortTasks(tasks, sort) {
  const list = tasks.slice();
  if (sort === "due") list.sort((a, b) => dueKey(a).localeCompare(dueKey(b)) || a.order - b.order);
  else if (sort === "priority") list.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.order - b.order);
  else if (sort === "title") list.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
  else if (sort === "updated") list.sort((a, b) => b.updatedAt - a.updatedAt);
  else list.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  return list;
}

export function filterTasks(tasks, filter, today) {
  if (filter === "active") return tasks.filter((task) => task.status === "active");
  if (filter === "completed") return tasks.filter((task) => task.status === "completed");
  if (filter === "today") return tasks.filter((task) => task.dueDate === today);
  if (filter === "upcoming") return tasks.filter((task) => task.dueDate && task.dueDate > today && task.status === "active");
  if (filter === "high") return tasks.filter((task) => task.priority === "high" && task.status === "active");
  return tasks.slice();
}

export function taskBadges(task, today, nowMinutes) {
  const badges = [];
  if (task.status === "completed") badges.push({ id: "completed", label: "Completed" });
  else if (task.dueDate && (task.dueDate < today || (task.dueDate === today && task.dueTime && timeToMinutes(task.dueTime) < nowMinutes))) {
    badges.push({ id: "overdue", label: "Overdue" });
  } else if (task.dueDate === today) badges.push({ id: "today", label: "Today" });
  else if (task.dueDate && task.dueDate > today) badges.push({ id: "upcoming", label: "Upcoming" });
  if (task.priority === "high" && task.status !== "completed") badges.push({ id: "high", label: "High priority" });
  else if (task.priority === "low") badges.push({ id: "low", label: "Low priority" });
  else badges.push({ id: "medium", label: "Medium priority" });
  return badges;
}

function timeToMinutes(value) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function todayGroups(state, now) {
  const today = localDate(now);
  const active = state.tasks.filter((task) => task.status === "active" && (!task.dueDate || task.dueDate <= today));
  const upcoming = state.tasks.filter((task) => task.status === "active" && task.dueDate > today);
  const completed = state.tasks.filter((task) => task.status === "completed" && task.completedAt && localDate(task.completedAt) === today);
  return {
    active: sortTasks(active, "manual"),
    upcoming: sortTasks(upcoming, "due"),
    completed: sortTasks(completed, "updated"),
  };
}

export function addProject(state, input, now, ctx) {
  const context = makeContext(ctx, now);
  const name = cleanLine(input.name, LIMITS.projectName);
  const errors = {};
  if (!name) errors.name = "Enter a project name.";
  if (state.projects.length >= LIMITS.projects) errors.name = "The project list is full.";
  const description = cleanText(input.description ?? "", LIMITS.projectDescription).trim();
  if ((input.description ?? "").length > LIMITS.projectDescription) errors.description = "Description is too long.";
  if (Object.keys(errors).length) return { ok: false, errors, state };
  const project = {
    id: context.id("project"),
    name,
    color: choice(input.color, PROJECT_COLORS, "olive"),
    description,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
  return { ok: true, errors: {}, project, state: touch({ ...state, projects: [...state.projects, project] }, now) };
}

export function updateProject(state, id, input, now) {
  const current = state.projects.find((project) => project.id === id);
  if (!current) return { ok: false, errors: { name: "That project is no longer here." }, state };
  const name = cleanLine(input.name ?? current.name, LIMITS.projectName);
  const errors = {};
  if (!name) errors.name = "Enter a project name.";
  const description = cleanText(input.description ?? current.description, LIMITS.projectDescription).trim();
  if (Object.keys(errors).length) return { ok: false, errors, state };
  const projects = state.projects.map((project) => project.id === id ? {
    ...project,
    name,
    description,
    color: choice(input.color ?? project.color, PROJECT_COLORS, project.color),
    updatedAt: now,
  } : project);
  return { ok: true, errors: {}, state: touch({ ...state, projects }, now) };
}

export function archiveProject(state, id, archived, now) {
  const projects = state.projects.map((project) => project.id === id
    ? { ...project, archived: archived === true, updatedAt: now }
    : project);
  let timer = state.timer;
  if (archived && timer.activeTaskId) {
    const task = state.tasks.find((item) => item.id === timer.activeTaskId);
    const project = projects.find((item) => item.id === task?.projectId);
    if (project?.archived) timer = { ...timer, activeTaskId: "" };
  }
  return touch({ ...state, projects, timer }, now);
}

export function deleteProject(state, id, now) {
  return touch({
    ...state,
    projects: state.projects.filter((project) => project.id !== id),
    tasks: state.tasks.map((task) => task.projectId === id ? { ...task, projectId: "", updatedAt: now } : task),
  }, now);
}

export function addNote(state, input, now, ctx) {
  const context = makeContext(ctx, now);
  if (state.notes.length >= LIMITS.notes) return { ok: false, error: "full", state };
  const note = {
    id: context.id("note"),
    title: cleanLine(input.title, LIMITS.noteTitle) || "Untitled note",
    body: cleanText(input.body ?? "", LIMITS.noteBody),
    taskId: state.tasks.some((task) => task.id === input.taskId) ? input.taskId : "",
    sessionId: state.sessions.some((session) => session.id === input.sessionId) ? input.sessionId : "",
    createdAt: now,
    updatedAt: now,
  };
  return { ok: true, note, state: touch({ ...state, notes: [note, ...state.notes] }, now) };
}

export function updateNote(state, id, input, now) {
  const notes = state.notes.map((note) => {
    if (note.id !== id) return note;
    const title = input.title === undefined ? note.title : cleanLine(input.title, LIMITS.noteTitle);
    const body = input.body === undefined ? note.body : cleanText(input.body, LIMITS.noteBody);
    let taskId = note.taskId;
    if (input.taskId !== undefined) taskId = state.tasks.some((task) => task.id === input.taskId) ? input.taskId : "";
    let sessionId = note.sessionId;
    if (input.sessionId !== undefined) sessionId = state.sessions.some((session) => session.id === input.sessionId) ? input.sessionId : "";
    return { ...note, title, body, taskId, sessionId, updatedAt: now };
  });
  return touch({ ...state, notes }, now);
}

export function deleteNote(state, id, now) {
  return touch({ ...state, notes: state.notes.filter((note) => note.id !== id) }, now);
}

export function addBlock(state, input, now, ctx) {
  const context = makeContext(ctx, now);
  const errors = {};
  const date = validDate(input.date || "");
  const start = validTime(input.start || "");
  const end = validTime(input.end || "");
  if (!date) errors.date = "Choose a date.";
  if (!start) errors.start = "Choose a start time.";
  if (!end) errors.end = "Choose an end time.";
  if (start && end && timeToMinutes(end) <= timeToMinutes(start)) errors.end = "End time must be after the start.";
  if (input.taskId && !state.tasks.some((task) => task.id === input.taskId)) errors.taskId = "Choose a task from this workspace.";
  if (!BLOCK_KINDS.includes(input.kind)) errors.kind = "Choose focus, break, or task.";
  if (state.blocks.length >= LIMITS.blocks) errors.date = "The schedule is full.";
  if (Object.keys(errors).length) return { ok: false, errors, state };
  const block = {
    id: context.id("block"),
    date,
    start,
    end,
    kind: input.kind,
    taskId: input.taskId || "",
    title: cleanLine(input.title, LIMITS.title),
    createdAt: now,
  };
  return { ok: true, errors: {}, block, state: touch({ ...state, blocks: [...state.blocks, block] }, now) };
}

export function deleteBlock(state, id, now) {
  return touch({ ...state, blocks: state.blocks.filter((block) => block.id !== id) }, now);
}

const SETTING_KEYS = Object.keys(defaultSettings());

export function validateSettings(patch) {
  const errors = {};
  const ranges = {
    focusMinutes: LIMITS.focusMinutes,
    shortBreakMinutes: LIMITS.shortBreakMinutes,
    longBreakMinutes: LIMITS.longBreakMinutes,
    longBreakEvery: LIMITS.longBreakEvery,
    dailyGoalMinutes: LIMITS.dailyGoalMinutes,
  };
  for (const [key, [min, max]] of Object.entries(ranges)) {
    if (patch[key] === undefined) continue;
    const number = Number(patch[key]);
    if (!Number.isInteger(number) || number < min || number > max) errors[key] = `Enter a whole number from ${min} to ${max}.`;
  }
  if (patch.theme !== undefined && !THEMES.includes(patch.theme)) errors.theme = "Choose light, dark, or system.";
  if (patch.accent !== undefined && !ACCENTS.includes(patch.accent)) errors.accent = "Choose an accent from the list.";
  if (patch.density !== undefined && !DENSITIES.includes(patch.density)) errors.density = "Choose comfortable or compact.";
  if (patch.ambient !== undefined && !AMBIENTS.includes(patch.ambient)) errors.ambient = "Choose an available sound or none.";
  if (patch.weekStartsOn !== undefined && patch.weekStartsOn !== 0 && patch.weekStartsOn !== 1) errors.weekStartsOn = "Week starts on Sunday or Monday.";
  if (patch.reducedMotion !== undefined && patch.reducedMotion !== "system" && patch.reducedMotion !== "reduce") {
    errors.reducedMotion = "Choose system or reduced motion.";
  }
  if (patch.quietStart !== undefined && validTime(patch.quietStart) === null) errors.quietStart = "Use a time like 22:00.";
  if (patch.quietEnd !== undefined && validTime(patch.quietEnd) === null) errors.quietEnd = "Use a time like 07:00.";
  if (patch.ambientVolume !== undefined) {
    const volume = Number(patch.ambientVolume);
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) errors.ambientVolume = "Volume must be between 0 and 1.";
  }
  for (const key of ["autoStartBreaks", "autoStartFocus", "confirmReset", "completionSound", "breakReminders", "sessionReminders", "taskReminders", "quietHoursEnabled"]) {
    if (patch[key] !== undefined && typeof patch[key] !== "boolean") errors[key] = "Choose on or off.";
  }
  return errors;
}

export function updateSettings(state, patch, now) {
  const errors = validateSettings(patch);
  if (Object.keys(errors).length) return { ok: false, errors, state };
  const settings = { ...state.settings };
  for (const key of SETTING_KEYS) {
    if (patch[key] !== undefined) settings[key] = patch[key];
  }
  let timer = state.timer;
  if (timer.status === "idle") {
    const plannedMs = modeDurationMs(settings, timer.mode);
    timer = { ...timer, plannedMs, remainingMs: plannedMs };
  }
  return { ok: true, errors: {}, state: touch({ ...state, settings, timer }, now) };
}

export function inQuietHours(settings, now) {
  if (!settings.quietHoursEnabled) return false;
  const start = validTime(settings.quietStart);
  const end = validTime(settings.quietEnd);
  if (!start || !end || start === end) return false;
  const minutes = localMinutes(now);
  const startMin = timeToMinutes(start);
  const endMin = timeToMinutes(end);
  if (startMin < endMin) return minutes >= startMin && minutes < endMin;
  return minutes >= startMin || minutes < endMin;
}

export function searchWorkspace(state, query) {
  const needle = cleanLine(query, 80).toLowerCase();
  if (needle.length < 1) return [];
  const results = [];
  for (const task of state.tasks) {
    const hay = `${task.title} ${task.description} ${task.tags.join(" ")}`.toLowerCase();
    if (hay.includes(needle)) results.push({ type: "task", id: task.id, title: task.title, detail: task.status === "completed" ? "Completed task" : "Task" });
  }
  for (const project of state.projects) {
    if (`${project.name} ${project.description}`.toLowerCase().includes(needle)) {
      results.push({ type: "project", id: project.id, title: project.name, detail: project.archived ? "Archived project" : "Project" });
    }
  }
  for (const note of state.notes) {
    if (`${note.title} ${note.body}`.toLowerCase().includes(needle)) {
      results.push({ type: "note", id: note.id, title: note.title, detail: "Note" });
    }
  }
  return results.slice(0, 12);
}

function completedFocusSessions(state) {
  return state.sessions.filter((session) => session.status === "completed" && session.mode === "focus");
}

export function focusMinutesOn(state, date, projectId) {
  return Math.round(completedFocusSessions(state)
    .filter((session) => localDate(session.endedAt) === date)
    .filter((session) => projectId === undefined || session.projectId === projectId)
    .reduce((sum, session) => sum + session.durationMs, 0) / 60000);
}

export function streakCount(state, now) {
  let cursor = localDate(now);
  const days = new Set(completedFocusSessions(state).map((session) => localDate(session.endedAt)));
  if (!days.has(cursor)) cursor = addDays(cursor, -1);
  let streak = 0;
  while (days.has(cursor) && streak < 366) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function dailySummary(state, now) {
  const date = localDate(now);
  const focusMinutes = focusMinutesOn(state, date);
  const completedSessions = completedFocusSessions(state).filter((session) => localDate(session.endedAt) === date).length;
  const tasksCompleted = state.tasks.filter((task) => task.completedAt && localDate(task.completedAt) === date).length;
  const tasksRemaining = state.tasks.filter((task) => task.status === "active").length;
  const goal = state.settings.dailyGoalMinutes;
  const remaining = Math.max(0, goal - focusMinutes);
  return {
    date,
    goalMinutes: goal,
    focusMinutes,
    goalRatio: goal ? Math.min(1, focusMinutes / goal) : 0,
    completedSessions,
    tasksCompleted,
    tasksRemaining,
    streak: streakCount(state, now),
    sessionsToGoal: remaining === 0 ? 0 : Math.ceil(remaining / state.settings.focusMinutes),
  };
}

export function weekDates(now, weekStartsOn) {
  const date = new Date(now);
  const diff = (date.getDay() - weekStartsOn + 7) % 7;
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate() - diff);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return localDate(day.getTime());
  });
}

export function weekdayLabel(date) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: "short" });
}

export function weeklySummary(state, now) {
  const dates = weekDates(now, state.settings.weekStartsOn);
  const previousAnchor = timestamp(...dates[0].split("-").map(Number), 12) - 24 * 60 * 60 * 1000;
  const previous = weekDates(previousAnchor, state.settings.weekStartsOn);
  const days = dates.map((date) => ({
    date,
    label: weekdayLabel(date),
    minutes: focusMinutesOn(state, date),
    sessions: completedFocusSessions(state).filter((session) => localDate(session.endedAt) === date).length,
  }));
  const totalMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const totalSessions = days.reduce((sum, day) => sum + day.sessions, 0);
  const highest = days.reduce((best, day) => day.minutes > best.minutes ? day : best, days[0]);
  const previousTotal = previous.reduce((sum, date) => sum + focusMinutesOn(state, date), 0);
  const tasksCompleted = state.tasks.filter((task) => task.completedAt && dates.includes(localDate(task.completedAt))).length;
  return {
    days,
    totalMinutes,
    totalSessions,
    averageMinutes: Math.round(totalMinutes / 7),
    highest,
    previousTotalMinutes: previousTotal,
    tasksCompleted,
    summary: days.map((day) => `${day.label} ${day.minutes} minutes, ${day.sessions} sessions`).join(". "),
  };
}

export function projectSummaries(state) {
  return state.projects.map((project) => {
    const tasks = state.tasks.filter((task) => task.projectId === project.id);
    const completedCount = tasks.filter((task) => task.status === "completed").length;
    const minutes = Math.round(completedFocusSessions(state)
      .filter((session) => session.projectId === project.id)
      .reduce((sum, session) => sum + session.durationMs, 0) / 60000);
    return {
      project,
      taskCount: tasks.length,
      completedCount,
      percent: tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0,
      minutes,
    };
  });
}

export function markNotification(state, id, read, now) {
  return touch({
    ...state,
    notifications: state.notifications.map((item) => item.id === id ? { ...item, read } : item),
  }, now);
}

export function dismissNotification(state, id, now) {
  return touch({ ...state, notifications: state.notifications.filter((item) => item.id !== id) }, now);
}

export function clearNotifications(state, now) {
  return touch({ ...state, notifications: [] }, now);
}

export function unreadCount(state) {
  return state.notifications.filter((item) => !item.read).length;
}

export function scanReminders(state, now, ctx) {
  if (!state.settings.taskReminders) return state;
  const context = makeContext(ctx, now);
  const today = localDate(now);
  const minutes = localMinutes(now);
  let next = state;
  for (const task of state.tasks) {
    if (task.status !== "active" || task.dueDate !== today) continue;
    if (task.dueTime && timeToMinutes(task.dueTime) > minutes) continue;
    if (!task.dueTime && task.priority !== "high") continue;
    next = notify(next, {
      id: context.id("notice"),
      kind: "task-due",
      ref: `task-due:${task.id}:${today}`,
      title: task.dueTime ? `${task.title} is due` : `${task.title} is due today`,
      body: task.dueTime ? `Due at ${task.dueTime}.` : "High priority and scheduled for today.",
      createdAt: now,
      read: false,
    });
  }
  return next === state ? state : touch(next, now);
}

export function daySchedule(state, date, now) {
  const items = [];
  for (const session of state.sessions) {
    if (localDate(session.startedAt) !== date) continue;
    const start = localMinutes(session.startedAt);
    const end = Math.min(24 * 60, start + Math.max(1, Math.round(session.durationMs / 60000)));
    items.push({
      id: session.id,
      source: "session",
      kind: session.mode === "focus" ? "focus" : "break",
      status: session.status,
      start,
      end,
      title: session.taskId ? (state.tasks.find((task) => task.id === session.taskId)?.title || modeLabel(session.mode)) : modeLabel(session.mode),
      detail: `${session.status === "completed" ? "Completed" : "Stopped"} · ${formatMinutes(Math.round(session.durationMs / 60000))}`,
    });
  }
  for (const block of state.blocks) {
    if (block.date !== date) continue;
    const task = state.tasks.find((item) => item.id === block.taskId);
    items.push({
      id: block.id,
      source: "block",
      kind: block.kind,
      status: "planned",
      start: timeToMinutes(block.start),
      end: timeToMinutes(block.end),
      title: block.title || task?.title || (block.kind === "break" ? "Break" : "Focus block"),
      detail: "Planned",
    });
  }
  for (const task of state.tasks) {
    if (task.dueDate !== date || !task.dueTime) continue;
    const start = timeToMinutes(task.dueTime);
    items.push({
      id: `due-${task.id}`,
      source: "task",
      kind: "task",
      status: task.status,
      start,
      end: Math.min(24 * 60, start + 30),
      title: task.title,
      detail: task.status === "completed" ? "Task completed" : "Task due",
    });
  }
  if (date === localDate(now) && (state.timer.status === "running" || state.timer.status === "paused")) {
    const start = state.timer.segmentStartedAt ? localMinutes(state.timer.segmentStartedAt) : localMinutes(now);
    const end = state.timer.status === "running"
      ? localMinutes(state.timer.endsAt)
      : Math.min(24 * 60, start + Math.max(1, Math.round(timerRemaining(state.timer, now) / 60000)));
    items.push({
      id: "active-timer",
      source: "timer",
      kind: state.timer.mode === "focus" ? "focus" : "break",
      status: state.timer.status,
      start,
      end: Math.max(start + 1, end),
      title: modeLabel(state.timer.mode),
      detail: state.timer.status === "running" ? "Active now" : "Paused",
    });
  }
  return items.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
}

function normalizeSettings(input) {
  const base = defaultSettings();
  if (!input || typeof input !== "object") return base;
  const patch = {};
  for (const key of SETTING_KEYS) if (key in input) patch[key] = input[key];
  const errors = validateSettings(patch);
  for (const key of Object.keys(patch)) if (!errors[key]) base[key] = patch[key];
  return base;
}

function normalizeTimer(input, settings) {
  const timer = blankTimer(settings);
  if (!input || typeof input !== "object") return timer;
  timer.mode = choice(input.mode, MODES, "focus");
  timer.status = choice(input.status, ["idle", "running", "paused", "finished"], "idle");
  timer.plannedMs = clampInt(input.plannedMs, 1000, 180 * 60000, modeDurationMs(settings, timer.mode));
  timer.remainingMs = clampInt(input.remainingMs, 0, timer.plannedMs, timer.plannedMs);
  timer.endsAt = typeof input.endsAt === "number" && Number.isFinite(input.endsAt) ? input.endsAt : null;
  timer.startedAt = typeof input.startedAt === "number" ? input.startedAt : null;
  timer.segmentStartedAt = typeof input.segmentStartedAt === "number" ? input.segmentStartedAt : null;
  timer.activeTaskId = typeof input.activeTaskId === "string" ? input.activeTaskId : "";
  timer.focusSessionsInCycle = clampInt(input.focusSessionsInCycle, 0, 12, 0);
  timer.awaitingChoice = input.awaitingChoice === true;
  timer.prompt = input.prompt === "focus-end" || input.prompt === "break-end" ? input.prompt : null;
  timer.finishedMode = choice(input.finishedMode, MODES, null);
  if (timer.status === "running" && typeof timer.endsAt !== "number") timer.status = "paused";
  if (timer.status !== "finished") {
    timer.awaitingChoice = false;
    timer.prompt = null;
  } else if (timer.awaitingChoice && !timer.prompt) {
    timer.prompt = timer.finishedMode === "focus" ? "focus-end" : "break-end";
  }
  return timer;
}

export function normalize(input, now = Date.now()) {
  const settings = normalizeSettings(input?.settings);
  const projects = [];
  for (const item of Array.isArray(input?.projects) ? input.projects : []) {
    const name = cleanLine(item?.name, LIMITS.projectName);
    if (!item || typeof item.id !== "string" || !name) continue;
    projects.push({
      id: item.id.slice(0, 80),
      name,
      color: choice(item.color, PROJECT_COLORS, "olive"),
      description: cleanText(item.description || "", LIMITS.projectDescription).trim(),
      archived: item.archived === true,
      createdAt: Number(item.createdAt) || now,
      updatedAt: Number(item.updatedAt) || now,
    });
    if (projects.length >= LIMITS.projects) break;
  }
  const projectIds = new Set(projects.map((project) => project.id));
  const tasks = [];
  for (const item of Array.isArray(input?.tasks) ? input.tasks : []) {
    const title = cleanLine(item?.title, LIMITS.title);
    if (!item || typeof item.id !== "string" || !title) continue;
    const dueDate = validDate(item.dueDate || "") || "";
    const dueTime = dueDate ? (validTime(item.dueTime || "") || "") : "";
    tasks.push({
      id: item.id.slice(0, 80),
      title,
      description: cleanText(item.description || "", LIMITS.description).trim(),
      dueDate,
      dueTime,
      priority: choice(item.priority, PRIORITIES, "medium"),
      projectId: projectIds.has(item.projectId) ? item.projectId : "",
      tags: parseTags(item.tags),
      estimatedSessions: clampInt(item.estimatedSessions, 1, 48, 1),
      completedSessions: clampInt(item.completedSessions, 0, 999, 0),
      status: item.status === "completed" ? "completed" : "active",
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : tasks.length + 1,
      subtasks: normalizeSubtasks(item.subtasks, { id: (prefix) => `${item.id}-${prefix}-${tasks.length}` }, now).slice(0, LIMITS.subtasks),
      createdAt: Number(item.createdAt) || now,
      updatedAt: Number(item.updatedAt) || now,
      completedAt: typeof item.completedAt === "number" ? item.completedAt : null,
    });
    if (tasks.length >= LIMITS.tasks) break;
  }
  const taskIds = new Set(tasks.map((task) => task.id));
  const sessions = [];
  for (const item of Array.isArray(input?.sessions) ? input.sessions : []) {
    if (!item || typeof item.id !== "string" || !MODES.includes(item.mode)) continue;
    if (item.status !== "completed" && item.status !== "stopped") continue;
    const durationMs = clampInt(item.durationMs, 0, 180 * 60000, 0);
    sessions.push({
      id: item.id.slice(0, 80),
      mode: item.mode,
      taskId: taskIds.has(item.taskId) ? item.taskId : "",
      projectId: projectIds.has(item.projectId) ? item.projectId : "",
      startedAt: Number(item.startedAt) || now,
      endedAt: Number(item.endedAt) || now,
      durationMs,
      status: item.status,
      note: cleanText(item.note || "", 2000),
    });
    if (sessions.length >= LIMITS.sessions) break;
  }
  const notes = [];
  for (const item of Array.isArray(input?.notes) ? input.notes : []) {
    if (!item || typeof item.id !== "string") continue;
    notes.push({
      id: item.id.slice(0, 80),
      title: cleanLine(item.title, LIMITS.noteTitle) || "Untitled note",
      body: cleanText(item.body || "", LIMITS.noteBody),
      taskId: taskIds.has(item.taskId) ? item.taskId : "",
      sessionId: sessions.some((session) => session.id === item.sessionId) ? item.sessionId : "",
      createdAt: Number(item.createdAt) || now,
      updatedAt: Number(item.updatedAt) || now,
    });
    if (notes.length >= LIMITS.notes) break;
  }
  const blocks = [];
  for (const item of Array.isArray(input?.blocks) ? input.blocks : []) {
    const date = validDate(item?.date || "");
    const start = validTime(item?.start || "");
    const end = validTime(item?.end || "");
    if (!item || typeof item.id !== "string" || !date || !start || !end || timeToMinutes(end) <= timeToMinutes(start)) continue;
    blocks.push({
      id: item.id.slice(0, 80),
      date,
      start,
      end,
      kind: choice(item.kind, BLOCK_KINDS, "focus"),
      taskId: taskIds.has(item.taskId) ? item.taskId : "",
      title: cleanLine(item.title || "", LIMITS.title),
      createdAt: Number(item.createdAt) || now,
    });
    if (blocks.length >= LIMITS.blocks) break;
  }
  const notifications = [];
  for (const item of Array.isArray(input?.notifications) ? input.notifications : []) {
    const title = cleanLine(item?.title, 140);
    if (!item || typeof item.id !== "string" || !title) continue;
    notifications.push({
      id: item.id.slice(0, 80),
      kind: cleanLine(item.kind || "info", 40) || "info",
      ref: cleanLine(item.ref || "", 120),
      title,
      body: cleanLine(item.body || "", 240),
      createdAt: Number(item.createdAt) || now,
      read: item.read === true,
    });
    if (notifications.length >= LIMITS.notifications) break;
  }
  const timer = normalizeTimer(input?.timer, settings);
  if (timer.activeTaskId && !taskIds.has(timer.activeTaskId)) timer.activeTaskId = "";
  return {
    schema: SCHEMA,
    settings,
    projects,
    tasks,
    notes,
    sessions,
    notifications,
    blocks,
    timer,
    updatedAt: Number(input?.updatedAt) || now,
  };
}

export function serialize(state) {
  return JSON.stringify(state);
}

export function hydrate(raw, now = Date.now()) {
  try {
    const data = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false, error: "parse", state: createWorkspace(now) };
    return { ok: true, error: null, state: normalize(data, now) };
  } catch {
    return { ok: false, error: "parse", state: createWorkspace(now) };
  }
}
