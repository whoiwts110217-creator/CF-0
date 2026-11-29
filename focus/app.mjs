// Caveman Focus workspace UI. Local only: no network and no account.

import {
  ACCENTS, AMBIENTS, BLOCK_KINDS, DENSITIES, FILTERS, MODES, PRIORITIES, PROJECT_COLORS, SORTS, STORAGE_KEY, THEMES,
  addBlock, addNote, addProject, addTask, archiveProject, chooseNext, clearNotifications,
  completeTask, createWorkspace, dailySummary, daySchedule, deleteBlock, deleteNote, deleteProject,
  deleteSession, deleteTask, discardTimer, dismissNotification, duplicateTask, elapsedMs, formatClock,
  formatMinutes, inQuietHours, localDate, localMinutes, markNotification, modeDurationMs, modeLabel,
  moveTask, pauseTimer, postponeTask, progressRatio, projectSummaries, reconcile, reopenTask,
  resetTimer, scanReminders, searchWorkspace, serialize, setActiveTask, setSessionNote, skipTimer,
  startTimer, switchMode, taskBadges, timerRemaining, todayGroups, toggleSubtask, unreadCount,
  updateNote, updateProject, updateSettings, updateTask, weeklySummary, filterTasks, sortTasks, reorderTasks, hydrate,
} from "./core.mjs";
import { createAmbient, canUseAudio, playCompletionTone } from "./audio.mjs";
import { browserStore, loadState, saveState } from "./store.mjs";
import { sampleWorkspace } from "./sample.mjs";
import { drawCast, moodForTimer } from "./characters.mjs";

const VIEW_TITLES = {
  today: "Today",
  tasks: "Tasks",
  focus: "Focus",
  projects: "Projects",
  schedule: "Schedule",
  notes: "Notes",
  statistics: "Statistics",
  settings: "Settings",
};

let state;
let store;
let storageError = null;
let rawBackup = "";
let route = { name: "focus", id: "" };
let taskFilter = "all";
let taskSort = "manual";
let taskProject = "";
let showArchived = false;
let scheduleDate = "";
let notifyOpen = false;
let navOpen = false;
let completionDraft = "";
let completionSession = "";
let noteSaveTimer = 0;
let dragId = "";
let ambient = null;
let lastTimerAnnouncement = "";
let lastCastKey = "";
let lastReminderScan = 0;
let modalResolver = null;

function h(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (typeof value === "function" && key.startsWith("on")) {
      node.addEventListener(key.slice(2), value);
      continue;
    }
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "checked" || key === "selected") node[key] = Boolean(value);
    else if (key === "value") node.value = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function ids() {
  return { id: (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}` };
}

function parseRoute() {
  const parts = (location.hash.replace(/^#/, "") || "/focus").split("/").filter(Boolean);
  const name = VIEW_TITLES[parts[0]] ? parts[0] : "focus";
  return { name, id: parts[1] || "" };
}

function announce(message) {
  const live = document.querySelector("#status-live");
  if (!live) return;
  live.textContent = "";
  setTimeout(() => { live.textContent = message; }, 20);
}

function toast(message) {
  if (!message) return;
  announce(message);
  const item = h("div", { class: "toast", role: "status", text: message });
  document.querySelector("#toasts").append(item);
  setTimeout(() => item.remove(), 3400);
}

function announceTimer(message) {
  const live = document.querySelector("#timer-live");
  if (!live || live.textContent === message) return;
  live.textContent = message;
}

function projectById(id) {
  return state.projects.find((project) => project.id === id) || null;
}

function taskById(id) {
  return state.tasks.find((task) => task.id === id) || null;
}

function persist() {
  if (!store || store.available === false) {
    storageError = "storage-unavailable";
    return;
  }
  try {
    saveState(store, state);
    if (storageError === "storage-unavailable") storageError = null;
  } catch {
    storageError = "storage-unavailable";
  }
}

function commit(next, message) {
  state = next;
  persist();
  render();
  if (message) toast(message);
}

function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = state.settings.theme;
  root.dataset.density = state.settings.density;
  root.dataset.accent = state.settings.accent;
  root.dataset.motion = state.settings.reducedMotion;
  const dark = state.settings.theme === "dark" || (state.settings.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelector('meta[name="theme-color"]').setAttribute("content", dark ? "#141714" : "#f3f0e8");
}

function paintClock(now = Date.now()) {
  const timer = state.timer;
  const remaining = timerRemaining(timer, now);
  const clock = document.querySelector("#clock");
  if (clock) clock.textContent = formatClock(timer.awaitingChoice ? 0 : remaining);
  const circle = document.querySelector("#timer-ring");
  if (circle) {
    const length = Number(circle.dataset.length);
    const ratio = timer.awaitingChoice ? 1 : progressRatio(timer, now);
    circle.setAttribute("stroke-dashoffset", String(length * (1 - ratio)));
  }
  const meta = document.querySelector("#clock-meta");
  if (meta && !timer.awaitingChoice) {
    const planned = Math.round((timer.plannedMs || modeDurationMs(state.settings, timer.mode)) / 60000);
    const spentMs = elapsedMs(timer, now);
    const status = timer.status === "running" ? "Running" : timer.status === "paused" ? "Paused" : "Ready";
    const spent = spentMs < 1000 ? "0 minutes" : spentMs < 60000 ? "less than 1 minute" : formatMinutes(Math.min(planned, Math.round(spentMs / 60000)));
    meta.textContent = `${status}. ${spent} of ${planned} minutes.`;
  }
  const chip = document.querySelector("#session-chip");
  if (chip) {
    if (timer.awaitingChoice) {
      chip.textContent = `${modeLabel(timer.finishedMode)} complete`;
      chip.classList.add("is-live");
    } else if (timer.status === "running" || timer.status === "paused") {
      const status = timer.status === "running" ? "Running" : "Paused";
      chip.textContent = `${modeLabel(timer.mode)} · ${formatClock(remaining)} · ${status}`;
      chip.classList.add("is-live");
    } else {
      chip.textContent = "No active session";
      chip.classList.remove("is-live");
    }
  }
  paintCasts(now);
  if (!timer.awaitingChoice) {
    const minute = Math.ceil(remaining / 60000);
    const status = timer.status === "running" ? "running" : timer.status === "paused" ? "paused" : "ready";
    const phrase = `${modeLabel(timer.mode)} ${status}, ${minute} minutes remaining`;
    if (phrase !== lastTimerAnnouncement && (timer.status === "running" || timer.status === "paused")) {
      lastTimerAnnouncement = phrase;
      announceTimer(phrase);
    }
  }
}

function onTimerEvent(event) {
  if (!event || event.type !== "completed") return;
  const label = event.mode === "focus" ? "Focus session complete" : `${modeLabel(event.mode)} complete`;
  const follow = event.autoStarted ? ` ${modeLabel(event.nextMode)} started.` : "";
  lastTimerAnnouncement = label;
  announceTimer(`${label}.${follow}`);
  toast(`${label}.${follow}`);
  completionDraft = "";
  completionSession = state.sessions[0]?.id || "";
  if (state.settings.completionSound && !inQuietHours(state.settings, Date.now())) playCompletionTone();
  const allowed = event.mode === "focus" ? state.settings.sessionReminders : state.settings.breakReminders;
  if (allowed && !inQuietHours(state.settings, Date.now())) desktopNotify(label, "Return to Caveman Focus to choose the next step.");
}

function desktopNotify(title, body) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try { new Notification(title, { body }); } catch { /* This browser refused the notification. */ }
}

function tick() {
  const now = Date.now();
  const result = reconcile(state, now, ids());
  if (result.event) {
    state = scanReminders(result.state, now, ids());
    persist();
    onTimerEvent(result.event);
    render();
    return;
  }
  if (now - lastReminderScan > 30000) {
    lastReminderScan = now;
    const reminded = scanReminders(state, now, ids());
    if (reminded !== state) {
      state = reminded;
      persist();
      render();
      return;
    }
  }
  paintClock(now);
}

function castNode(mood, frame, className) {
  const node = h("div", { class: className });
  node.append(drawCast(document, mood, frame));
  return node;
}

function paintCasts(now = Date.now()) {
  const mood = moodForTimer(state.timer);
  const reduce = document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frame = mood === "focus" && !reduce && Math.floor(now / 480) % 2 === 1 ? "walk" : "idle";
  const key = `${mood}:${frame}`;
  if (key === lastCastKey && document.querySelector("#sidebar-cast svg")) return;
  lastCastKey = key;
  for (const [id, className] of [["sidebar-cast", "cast cast-side"], ["header-cast", "cast cast-sm"], ["timer-cast", "cast cast-lg"]]) {
    const slot = document.querySelector("#" + id);
    if (!slot) continue;
    slot.className = className;
    slot.replaceChildren(drawCast(document, id === "sidebar-cast" ? "idle" : mood, frame));
  }
}

function emptyCopy(title, body, action) {
  return h("div", { class: "empty" }, [
    castNode("idle", "idle", "cast cast-lg"),
    h("h2", { text: title }),
    h("p", { text: body }),
    action || null,
  ]);
}

function badges(task) {
  return h("ul", { class: "badges" }, taskBadges(task, localDate(Date.now()), localMinutes(Date.now())).map((badge) =>
    h("li", { class: `badge badge-${badge.id}`, text: badge.label })));
}

function dueLabel(task) {
  if (!task.dueDate) return "No due date";
  const [year, month, day] = task.dueDate.split("-").map(Number);
  const date = new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return task.dueTime ? `Due ${date} at ${task.dueTime}` : `Due ${date}`;
}

function taskRow(task, visibleIds, moves = false) {
  const project = projectById(task.projectId);
  return h("li", { class: "task-row", "data-task-id": task.id, draggable: moves ? "true" : "false" }, [
    h("button", {
      type: "button",
      class: "btn secondary",
      "data-action": task.status === "completed" ? "reopen-task" : "complete-task",
      "data-id": task.id,
      "aria-label": task.status === "completed" ? `Reopen ${task.title}` : `Complete ${task.title}`,
      text: task.status === "completed" ? "Reopen" : "Done",
    }),
    h("div", { class: "task-main" }, [
      h("button", { type: "button", class: "linkish", "data-action": "open-task", "data-id": task.id, text: task.title }),
      h("p", { class: "meta", text: `${dueLabel(task)} · ${task.completedSessions} of ${task.estimatedSessions} sessions${project ? ` · ${project.name}` : ""}` }),
      badges(task),
      task.tags.length ? h("p", { class: "meta", text: `Tags: ${task.tags.join(", ")}` }) : null,
      h("div", { class: "row-actions" }, [
        h("button", { type: "button", class: "btn secondary", "data-action": "start-focus", "data-id": task.id, text: "Start focus" }),
        h("button", { type: "button", class: "btn ghost", "data-action": "edit-task", "data-id": task.id, text: "Edit" }),
        moves ? h("button", { type: "button", class: "btn ghost", "data-action": "move-task", "data-id": task.id, "data-direction": "up", "aria-label": `Move ${task.title} up`, text: "Up" }) : null,
        moves ? h("button", { type: "button", class: "btn ghost", "data-action": "move-task", "data-id": task.id, "data-direction": "down", "aria-label": `Move ${task.title} down`, text: "Down" }) : null,
      ]),
    ]),
  ]);
}

function renderToday() {
  const now = Date.now();
  const summary = dailySummary(state, now);
  const groups = todayGroups(state, now);
  const goal = Math.round(summary.goalRatio * 100);
  return h("div", { class: "today-grid" }, [
    h("section", { class: "panel" }, [
      h("h2", { text: "Daily goal" }),
      h("p", { text: `${summary.focusMinutes} of ${summary.goalMinutes} minutes focused. ${summary.sessionsToGoal === 0 ? "Goal met." : `${summary.sessionsToGoal} focus sessions left at the current length.`}` }),
      h("meter", { min: "0", max: "100", value: String(goal), "aria-label": "Daily focus goal" }, `${goal}%`),
      h("div", { class: "stat-row" }, [
        stat("Focus time", formatMinutes(summary.focusMinutes)),
        stat("Sessions", String(summary.completedSessions)),
        stat("Tasks done", String(summary.tasksCompleted)),
        stat("Still open", String(summary.tasksRemaining)),
        stat("Streak", `${summary.streak} days`),
      ]),
      h("form", { id: "quick-add" }, [
        h("label", { class: "field" }, [
          h("span", { text: "Quick add a task for today" }),
          h("input", { name: "title", maxlength: "160", required: "true", placeholder: "Task title" }),
        ]),
        h("button", { type: "submit", class: "btn", text: "Add task" }),
      ]),
    ]),
    h("div", { class: "layout" }, [
      taskGroup("Active", groups.active, "Nothing is due today. Add a task, or leave the list clear."),
      taskGroup("Upcoming", groups.upcoming, "No upcoming tasks."),
      taskGroup("Completed today", groups.completed, "No tasks completed today yet."),
      state.tasks.length === 0 ? h("button", { type: "button", class: "btn secondary", "data-action": "load-sample", text: "Load sample workspace" }) : null,
    ]),
  ]);
}

function stat(label, value) {
  return h("div", { class: "stat" }, [h("span", { text: label }), h("b", { text: value })]);
}

function taskGroup(title, tasks, empty) {
  return h("section", { class: "panel" }, [
    h("h2", { class: "section-title", text: title }),
    tasks.length ? h("ul", { class: "task-list" }, tasks.map((task) => taskRow(task, tasks.map((item) => item.id), false))) : h("p", { class: "hint", text: empty }),
  ]);
}

function renderTasks() {
  const tasks = visibleTasks();
  const selected = taskById(route.id);
  return h("div", { class: route.id ? "split" : "layout" }, [
    h("section", { class: "panel" }, [
      h("div", { class: "filters" }, [
        ...FILTERS.map((filter) => h("button", {
          type: "button",
          class: "btn secondary chip",
          "data-action": "filter",
          "data-filter": filter,
          "aria-pressed": taskFilter === filter ? "true" : "false",
          text: filter === "high" ? "High priority" : filter[0].toUpperCase() + filter.slice(1),
        })),
        h("label", {}, [
          "Sort",
          h("select", { id: "task-sort" }, SORTS.map((sort) => h("option", { value: sort, selected: taskSort === sort, text: sort === "updated" ? "Recently updated" : sort[0].toUpperCase() + sort.slice(1) }))),
        ]),
        h("label", {}, [
          "Project",
          h("select", { id: "task-project" }, [
            h("option", { value: "", text: "All projects" }),
            ...state.projects.map((project) => h("option", { value: project.id, selected: taskProject === project.id, text: project.archived ? `${project.name} (archived)` : project.name })),
          ]),
        ]),
        h("button", { type: "button", class: "btn", "data-action": "add-task", text: "New task" }),
      ]),
      tasks.length
        ? h("ul", { id: "task-list", class: "task-list" }, tasks.map((task) => taskRow(task, tasks.map((item) => item.id), taskSort === "manual")))
        : emptyCopy("No tasks in this view", taskFilter === "all" && !taskProject ? "Add a task when you know the next small step." : "Nothing matches this filter.", h("button", { type: "button", class: "btn", "data-action": "add-task", text: "New task" })),
      taskSort === "manual" ? h("p", { class: "hint", text: "Drag a row, or use Up and Down, to reorder the manual list." }) : null,
    ]),
    selected ? taskDetail(selected) : route.id ? emptyCopy("Task not found", "It may have been deleted.") : null,
  ]);
}

function visibleTasks() {
  const today = localDate(Date.now());
  let tasks = filterTasks(state.tasks, taskFilter, today);
  if (taskProject) tasks = tasks.filter((task) => task.projectId === taskProject);
  return sortTasks(tasks, taskSort);
}

function taskDetail(task) {
  const project = projectById(task.projectId);
  const history = state.sessions.filter((session) => session.taskId === task.id).slice(0, 5);
  return h("article", { class: "panel" }, [
    h("h2", { text: task.title }),
    h("p", { class: "meta", text: `${project ? project.name : "No project"} · ${dueLabel(task)}` }),
    badges(task),
    h("p", { text: task.description || "No description." }),
    h("p", { text: `${task.completedSessions} of ${task.estimatedSessions} estimated sessions completed.` }),
    task.tags.length ? h("p", { text: `Tags: ${task.tags.join(", ")}` }) : null,
    task.subtasks.length ? h("ul", { class: "subtasks" }, task.subtasks.map((sub) => h("li", {}, [
      h("label", { class: "check" }, [
        h("input", { type: "checkbox", checked: sub.done, "data-action": "toggle-sub", "data-id": task.id, "data-sub": sub.id }),
        h("span", { text: sub.title }),
      ]),
    ]))) : null,
    h("div", { class: "row-actions" }, [
      h("button", { type: "button", class: "btn", "data-action": "start-focus", "data-id": task.id, text: "Start focus" }),
      h("button", { type: "button", class: "btn secondary", "data-action": "edit-task", "data-id": task.id, text: "Edit" }),
      h("button", { type: "button", class: "btn secondary", "data-action": "postpone-task", "data-id": task.id, text: "Postpone" }),
      h("button", { type: "button", class: "btn secondary", "data-action": "duplicate-task", "data-id": task.id, text: "Duplicate" }),
      h("button", { type: "button", class: "btn danger", "data-action": "delete-task", "data-id": task.id, text: "Delete" }),
    ]),
    h("h3", { text: "Recent sessions" }),
    history.length ? h("ul", { class: "session-list" }, history.map((session) => h("li", { text: `${modeLabel(session.mode)} · ${formatMinutes(Math.round(session.durationMs / 60000))} · ${session.status}` }))) : h("p", { class: "hint", text: "No sessions for this task yet." }),
  ]);
}

function renderFocus() {
  const now = Date.now();
  const timer = state.timer;
  const task = taskById(timer.activeTaskId);
  const summary = dailySummary(state, now);
  const radius = 88;
  const length = 2 * Math.PI * radius;
  const ratio = timer.awaitingChoice ? 1 : progressRatio(timer, now);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 200 200");
  svg.setAttribute("aria-hidden", "true");
  const back = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  const ring = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  for (const circle of [back, ring]) {
    circle.setAttribute("cx", "100");
    circle.setAttribute("cy", "100");
    circle.setAttribute("r", String(radius));
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke-width", "10");
  }
  back.setAttribute("stroke", "currentColor");
  back.setAttribute("opacity", "0.18");
  ring.setAttribute("stroke", "currentColor");
  ring.setAttribute("stroke-linecap", "round");
  ring.setAttribute("stroke-dasharray", String(length));
  ring.setAttribute("stroke-dashoffset", String(length * (1 - ratio)));
  ring.id = "timer-ring";
  ring.dataset.length = String(length);
  ring.setAttribute("transform", "rotate(-90 100 100)");
  svg.append(back, ring);
  const running = timer.status === "running";
  const paused = timer.status === "paused";
  return h("div", { class: "focus-layout" }, [
    h("section", { class: "timer-card", "aria-labelledby": "clock" }, [
      h("div", { class: "tabs", role: "tablist", "aria-label": "Timer mode" }, MODES.map((mode) => h("button", {
        type: "button",
        class: "btn secondary tab",
        role: "tab",
        "data-action": "mode",
        "data-mode": mode,
        "aria-selected": timer.mode === mode ? "true" : "false",
        text: modeLabel(mode),
      }))),
      h("div", { class: "timer-face" }, [
        svg,
        h("div", { class: "timer-readout" }, [
          h("p", { id: "clock", class: "timer-clock", text: formatClock(timer.awaitingChoice ? 0 : timerRemaining(timer, now)) }),
          h("p", { class: "timer-mode", text: timer.awaitingChoice ? `${modeLabel(timer.finishedMode)} finished` : modeLabel(timer.mode) }),
        ]),
      ]),
      h("div", { id: "timer-cast", class: "cast cast-lg" }),
      h("p", { id: "clock-meta", class: "hint", text: "" }),
      h("div", { class: "controls" }, [
        h("button", { type: "button", class: "btn", "data-action": running ? "pause" : "start", text: running ? "Pause" : paused ? "Resume" : "Start" }),
        h("button", { type: "button", class: "btn secondary", "data-action": "reset", text: "Reset" }),
        h("button", { type: "button", class: "btn ghost", "data-action": "discard", text: "Discard" }),
        h("button", { type: "button", class: "btn ghost", "data-action": "skip", text: "Skip" }),
        h("button", { type: "button", class: "btn secondary", "data-action": document.body.classList.contains("focus-mode") ? "exit-focus" : "enter-focus", text: document.body.classList.contains("focus-mode") ? "Exit focus mode" : "Distraction-free" }),
      ]),
      h("p", { class: "hint", text: "Space starts or pauses when you are not typing. N creates a task." }),
      h("p", { text: `${summary.completedSessions} focus ${summary.completedSessions === 1 ? "session" : "sessions"} today · ${summary.streak} ${summary.streak === 1 ? "day" : "days"} streak` }),
      timer.awaitingChoice ? completionPanel() : null,
    ]),
    h("aside", { class: "task-card" }, [
      h("h2", { text: "Active task" }),
      task ? h("div", {}, [
        h("p", { class: "linkish", text: task.title }),
        h("p", { class: "meta", text: `${projectById(task.projectId)?.name || "No project"} · ${task.priority} priority` }),
        badges(task),
        h("p", { text: `${task.completedSessions} completed of ${task.estimatedSessions} estimated sessions.` }),
        task.description ? h("p", { text: task.description.slice(0, 180) }) : null,
        h("div", { class: "row-actions" }, [
          h("button", { type: "button", class: "btn secondary", "data-action": "pick-task", text: "Change task" }),
          h("button", { type: "button", class: "btn secondary", "data-action": task.status === "completed" ? "reopen-task" : "complete-task", "data-id": task.id, text: task.status === "completed" ? "Reopen" : "Complete task" }),
          h("button", { type: "button", class: "btn ghost", "data-action": "open-task", "data-id": task.id, text: "Details" }),
          h("button", { type: "button", class: "btn ghost", "data-action": "clear-task", text: "Clear task" }),
        ]),
      ]) : h("div", {}, [
        h("p", { text: "No task selected. The timer still works." }),
        h("div", { class: "row-actions" }, [
          h("button", { type: "button", class: "btn", "data-action": "pick-task", text: "Pick a task" }),
          h("button", { type: "button", class: "btn secondary", "data-action": "create-assign", text: "Create and assign" }),
        ]),
      ]),
      state.tasks.length === 0 ? h("button", { type: "button", class: "btn ghost", "data-action": "load-sample", text: "Load sample workspace" }) : null,
    ]),
  ]);
}

function completionPanel() {
  const focusEnd = state.timer.prompt === "focus-end";
  return h("div", { class: "panel" }, [
    h("h2", { text: focusEnd ? "Focus session complete" : "Break complete" }),
    h("p", { text: focusEnd ? "Recorded. Start a break, keep going, or stop." : "The task you selected is still here." }),
    h("div", { class: "controls" }, focusEnd ? [
      h("button", { type: "button", class: "btn", "data-action": "choice", "data-choice": "break", text: `Start ${modeLabel(state.timer.mode).toLowerCase()}` }),
      h("button", { type: "button", class: "btn secondary", "data-action": "choice", "data-choice": "again", text: "Keep focusing" }),
      h("button", { type: "button", class: "btn ghost", "data-action": "choice", "data-choice": "stop", text: "Stop for now" }),
    ] : [
      h("button", { type: "button", class: "btn", "data-action": "choice", "data-choice": "focus", text: "Return to focus" }),
      h("button", { type: "button", class: "btn secondary", "data-action": "choice", "data-choice": "extend", text: "Extend break" }),
      h("button", { type: "button", class: "btn ghost", "data-action": "choice", "data-choice": "stop", text: "Stop for now" }),
    ]),
    h("label", { class: "field" }, [
      h("span", { text: "Optional note" }),
      h("textarea", { id: "completion-note", maxlength: "2000", text: completionDraft }),
    ]),
  ]);
}

function renderProjects() {
  const selected = projectById(route.id);
  if (selected) return projectDetail(selected);
  const cards = projectSummaries(state).filter((item) => showArchived || !item.project.archived);
  return h("div", { class: "layout" }, [
    h("div", { class: "row-actions" }, [
      h("button", { type: "button", class: "btn", "data-action": "add-project", text: "Add project" }),
      h("button", { type: "button", class: "btn secondary", "data-action": "toggle-archived", "aria-pressed": showArchived ? "true" : "false", text: showArchived ? "Hide archived" : "Show archived" }),
    ]),
    cards.length ? h("div", { class: "card-grid" }, cards.map(projectCard)) : emptyCopy("No projects yet", "Projects group tasks and keep a record of time spent.", h("button", { type: "button", class: "btn", "data-action": "add-project", text: "Add project" })),
  ]);
}

function projectCard(item) {
  const { project } = item;
  return h("article", { class: "card" }, [
    h("p", { class: "meta" }, [
      h("span", { class: "swatch", "data-color": project.color, "aria-hidden": "true" }),
      ` ${project.color} ${project.archived ? "· Archived" : ""}`,
    ]),
    h("h3", {}, [h("a", { href: `#/projects/${project.id}`, text: project.name })]),
    h("p", { text: `${item.completedCount} of ${item.taskCount} tasks done (${item.percent}%).` }),
    h("meter", { min: "0", max: "100", value: String(item.percent), "aria-label": `${project.name} completion` }, `${item.percent}%`),
    h("p", { class: "meta", text: `${formatMinutes(item.minutes)} invested` }),
  ]);
}

function projectDetail(project) {
  const summary = projectSummaries(state).find((item) => item.project.id === project.id);
  const tasks = sortTasks(state.tasks.filter((task) => task.projectId === project.id), "manual");
  return h("article", { class: "panel" }, [
    h("p", { class: "meta" }, [h("a", { href: "#/projects", text: "All projects" })]),
    h("h2", { text: project.name }),
    h("p", { text: project.description || "No description." }),
    h("p", { text: `${summary.completedCount} of ${summary.taskCount} tasks done (${summary.percent}%). ${formatMinutes(summary.minutes)} of focus time. Color: ${project.color}. ${project.archived ? "Archived." : "Active."}` }),
    h("meter", { min: "0", max: "100", value: String(summary.percent), "aria-label": `${project.name} completion` }, `${summary.percent}%`),
    h("div", { class: "row-actions" }, [
      h("button", { type: "button", class: "btn", "data-action": "add-task", "data-project": project.id, text: "Add task" }),
      h("button", { type: "button", class: "btn secondary", "data-action": "edit-project", "data-id": project.id, text: "Edit" }),
      h("button", { type: "button", class: "btn secondary", "data-action": "archive-project", "data-id": project.id, text: project.archived ? "Unarchive" : "Archive" }),
      h("button", { type: "button", class: "btn secondary", "data-action": "filter-project", "data-id": project.id, text: "Show in tasks" }),
      h("button", { type: "button", class: "btn danger", "data-action": "delete-project", "data-id": project.id, text: "Delete" }),
    ]),
    tasks.length ? h("ul", { class: "task-list" }, tasks.map((task) => taskRow(task, tasks.map((item) => item.id)))) : h("p", { class: "hint", text: "No tasks in this project yet." }),
  ]);
}

function renderSchedule() {
  const items = daySchedule(state, scheduleDate, Date.now());
  const today = localDate(Date.now());
  const nowMin = localMinutes(Date.now());
  const rows = [];
  let markerPlaced = scheduleDate !== today;
  for (const item of items) {
    if (!markerPlaced && item.start > nowMin) {
      rows.push(h("li", { class: "schedule-item now-marker", text: `Current time ${formatTime(nowMin)}` }));
      markerPlaced = true;
    }
    rows.push(scheduleRow(item));
  }
  if (!markerPlaced) rows.push(h("li", { class: "schedule-item now-marker", text: `Current time ${formatTime(nowMin)}` }));
  return h("div", { class: "layout" }, [
    h("section", { class: "panel" }, [
      h("div", { class: "row-actions" }, [
        h("button", { type: "button", class: "btn secondary", "data-action": "schedule-prev", text: "Previous day" }),
        h("button", { type: "button", class: "btn secondary", "data-action": "schedule-today", text: "Today" }),
        h("button", { type: "button", class: "btn secondary", "data-action": "schedule-next", text: "Next day" }),
      ]),
      h("h2", { text: prettyDate(scheduleDate) }),
      h("p", { class: "hint", text: "Completed, active, and planned blocks for this day. This schedule stays on this device." }),
      rows.length ? h("ul", { class: "schedule-list" }, rows) : null,
      items.length === 0 ? h("p", { class: "hint", text: "No focus blocks or due tasks on this day." }) : null,
    ]),
    blockForm(),
  ]);
}

function formatTime(minutes) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function prettyDate(date) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}

function scheduleRow(item) {
  const status = item.status === "completed" || item.status === "stopped" ? item.detail : item.status === "running" ? "Active" : item.status === "paused" ? "Paused" : item.detail;
  return h("li", { class: `schedule-item${item.status === "running" ? " is-active" : ""}${item.status === "completed" ? " is-done" : ""}` }, [
    h("div", {}, [
      h("strong", { text: `${formatTime(item.start)}–${formatTime(item.end)} ` }),
      h("span", { text: item.title }),
      h("p", { class: "meta", text: `${item.kind} · ${status}` }),
      item.source === "block" ? h("button", { type: "button", class: "btn ghost", "data-action": "delete-block", "data-id": item.id, text: "Remove block" }) : null,
    ]),
  ]);
}

function blockForm() {
  return h("form", { id: "block-form", class: "panel" }, [
    h("h2", { text: "Add a block" }),
    h("label", { class: "field" }, [h("span", { text: "Date" }), h("input", { name: "date", type: "date", value: scheduleDate, required: "true" })]),
    h("label", { class: "field" }, [h("span", { text: "Start" }), h("input", { name: "start", type: "time", required: "true" })]),
    h("label", { class: "field" }, [h("span", { text: "End" }), h("input", { name: "end", type: "time", required: "true" })]),
    h("label", { class: "field" }, [h("span", { text: "Kind" }), h("select", { name: "kind" }, BLOCK_KINDS.map((kind) => h("option", { value: kind, text: kind })))]),
    h("label", { class: "field" }, [h("span", { text: "Title" }), h("input", { name: "title", maxlength: "160" })]),
    h("label", { class: "field" }, [
      h("span", { text: "Task" }),
      h("select", { name: "taskId" }, [h("option", { value: "", text: "None" }), ...state.tasks.map((task) => h("option", { value: task.id, text: task.title }))]),
    ]),
    h("p", { id: "block-error", class: "field-error", hidden: "true" }),
    h("button", { type: "submit", class: "btn", text: "Add block" }),
  ]);
}

function renderNotes() {
  const selected = state.notes.find((note) => note.id === route.id) || null;
  return h("div", { class: "notes-layout" }, [
    h("section", { class: "panel" }, [
      h("div", { class: "row-actions" }, [h("button", { type: "button", class: "btn", "data-action": "add-note", text: "New note" })]),
      state.notes.length ? h("ul", { class: "note-list" }, state.notes.map((note) => h("li", {}, [
        h("a", { href: `#/notes/${note.id}`, "aria-current": note.id === route.id ? "page" : null, text: note.title || "Untitled note" }),
      ]))) : emptyCopy("No notes yet", "Notes are plain text and stay in this browser."),
    ]),
    selected ? noteEditor(selected) : h("section", { class: "panel" }, [h("p", { class: "hint", text: route.id ? "That note is gone." : "Select a note or create one." })]),
  ]);
}

function noteEditor(note) {
  const title = h("input", { id: "note-title", value: note.title, maxlength: "120" });
  const body = h("textarea", { id: "note-body" });
  body.value = note.body;
  const taskSelect = h("select", { id: "note-task" }, [h("option", { value: "", text: "No task" }), ...state.tasks.map((task) => h("option", { value: task.id, selected: note.taskId === task.id, text: task.title }))]);
  const sessionSelect = h("select", { id: "note-session" }, [h("option", { value: "", text: "No session" }), ...state.sessions.slice(0, 30).map((session) => h("option", { value: session.id, selected: note.sessionId === session.id, text: `${modeLabel(session.mode)} · ${new Date(session.startedAt).toLocaleString()}` }))]);
  return h("form", { id: "note-editor", class: "panel", "data-id": note.id }, [
    h("label", { class: "field" }, [h("span", { text: "Title" }), title]),
    h("label", { class: "field" }, [h("span", { text: "Note" }), body]),
    h("label", { class: "field" }, [h("span", { text: "Linked task" }), taskSelect]),
    h("label", { class: "field" }, [h("span", { text: "Linked session" }), sessionSelect]),
    h("p", { id: "note-status", role: "status", class: "hint", text: "Saved" }),
    h("button", { type: "button", class: "btn danger", "data-action": "delete-note", "data-id": note.id, text: "Delete note" }),
  ]);
}

function renderStats() {
  const now = Date.now();
  const daily = dailySummary(state, now);
  const week = weeklySummary(state, now);
  const projects = projectSummaries(state).filter((item) => item.minutes > 0 || item.taskCount > 0);
  const max = Math.max(1, ...week.days.map((day) => day.minutes));
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 360 180");
  svg.setAttribute("class", "chart");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-labelledby", "week-summary");
  week.days.forEach((day, index) => {
    const height = Math.round((day.minutes / max) * 110);
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", String(18 + index * 48));
    rect.setAttribute("y", String(130 - height));
    rect.setAttribute("width", "28");
    rect.setAttribute("height", String(Math.max(height, day.minutes ? 2 : 0)));
    rect.setAttribute("rx", "4");
    rect.setAttribute("fill", "currentColor");
    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.setAttribute("x", String(32 + index * 48));
    label.setAttribute("y", "154");
    label.setAttribute("text-anchor", "middle");
    label.textContent = day.label;
    const value = document.createElementNS("http://www.w3.org/2000/svg", "text");
    value.setAttribute("x", String(32 + index * 48));
    value.setAttribute("y", String(124 - height));
    value.setAttribute("text-anchor", "middle");
    value.textContent = String(day.minutes);
    svg.append(rect, value, label);
  });
  const comparison = week.totalMinutes === week.previousTotalMinutes
    ? "Same focus time as the previous week."
    : week.totalMinutes > week.previousTotalMinutes
      ? `${week.totalMinutes - week.previousTotalMinutes} more minutes than the previous week.`
      : `${week.previousTotalMinutes - week.totalMinutes} fewer minutes than the previous week.`;
  return h("div", { class: "stats-grid" }, [
    h("section", { class: "panel" }, [
      h("h2", { text: "This week" }),
      svg,
      h("p", { id: "week-summary", text: `${week.summary}. Highest day: ${week.highest.label}, ${week.highest.minutes} minutes. Average ${week.averageMinutes} minutes a day. ${comparison}` }),
      h("div", { class: "stat-row" }, [
        stat("Week total", formatMinutes(week.totalMinutes)),
        stat("Sessions", String(week.totalSessions)),
        stat("Tasks done", String(week.tasksCompleted)),
        stat("Average", formatMinutes(week.averageMinutes)),
      ]),
    ]),
    h("section", { class: "panel" }, [
      h("h2", { text: "Today" }),
      h("p", { text: `${daily.focusMinutes} of ${daily.goalMinutes} minutes. ${daily.completedSessions} sessions. ${daily.tasksCompleted} tasks completed. ${daily.tasksRemaining} still open. Streak ${daily.streak} days.` }),
      h("h2", { text: "By project" }),
      projects.length ? h("ul", { class: "session-list" }, projects.map((item) => h("li", { class: "session-row" }, [
        h("div", {}, [
          h("strong", { text: item.project.name }),
          h("p", { class: "meta", text: `${formatMinutes(item.minutes)} · ${item.completedCount} of ${item.taskCount} tasks · ${item.percent}% · ${item.project.archived ? "Archived" : "Active"}` }),
          h("meter", { min: "0", max: "100", value: String(item.percent), "aria-label": `${item.project.name} completion` }, `${item.percent}%`),
        ]),
      ]))) : h("p", { class: "hint", text: "No project time yet." }),
    ]),
    h("section", { class: "panel" }, [
      h("h2", { text: "Session history" }),
      state.sessions.length ? h("ul", { class: "session-list" }, state.sessions.slice(0, 40).map((session) => {
        const task = taskById(session.taskId);
        const project = projectById(session.projectId);
        return h("li", { class: "session-row" }, [
          h("div", {}, [
            h("strong", { text: task?.title || modeLabel(session.mode) }),
            h("p", { class: "meta", text: `${project?.name || "No project"} · ${new Date(session.startedAt).toLocaleString()} · ${formatMinutes(Math.round(session.durationMs / 60000))} · ${session.status === "completed" ? "Completed" : "Stopped"}` }),
            session.note ? h("p", { text: session.note }) : null,
            h("button", { type: "button", class: "btn ghost", "data-action": "delete-session", "data-id": session.id, text: "Remove" }),
          ]),
        ]);
      })) : h("p", { class: "hint", text: "No session history yet. A finished focus period will be listed here." }),
    ]),
  ]);
}

function renderSettings() {
  const settings = state.settings;
  const audioOk = canUseAudio();
  const permission = typeof Notification === "undefined" ? "Not available in this browser" : Notification.permission === "granted" ? "Allowed" : Notification.permission === "denied" ? "Blocked" : "Not requested";
  return h("form", { id: "settings-form", class: "layout" }, [
    h("section", { class: "panel" }, [
      h("h2", { text: "Timer" }),
      numberField("focusMinutes", "Focus minutes", settings.focusMinutes, 1, 180),
      numberField("shortBreakMinutes", "Short break minutes", settings.shortBreakMinutes, 1, 60),
      numberField("longBreakMinutes", "Long break minutes", settings.longBreakMinutes, 1, 120),
      numberField("longBreakEvery", "Long break every N focus sessions", settings.longBreakEvery, 2, 12),
      numberField("dailyGoalMinutes", "Daily focus goal in minutes", settings.dailyGoalMinutes, 5, 720),
      checkField("autoStartBreaks", "Start breaks automatically", settings.autoStartBreaks),
      checkField("autoStartFocus", "Start the next focus automatically", settings.autoStartFocus),
      checkField("confirmReset", "Ask before resetting an active timer", settings.confirmReset),
      checkField("completionSound", "Play a short sound when a period ends", settings.completionSound),
    ]),
    h("section", { class: "panel" }, [
      h("h2", { text: "Reminders" }),
      checkField("sessionReminders", "Session completion reminders", settings.sessionReminders),
      checkField("breakReminders", "Break reminders", settings.breakReminders),
      checkField("taskReminders", "Task due reminders", settings.taskReminders),
      checkField("quietHoursEnabled", "Quiet hours", settings.quietHoursEnabled),
      h("label", { class: "field" }, [h("span", { text: "Quiet hours start" }), h("input", { name: "quietStart", type: "time", value: settings.quietStart })]),
      h("label", { class: "field" }, [h("span", { text: "Quiet hours end" }), h("input", { name: "quietEnd", type: "time", value: settings.quietEnd })]),
      h("p", { text: `Desktop notifications: ${permission}.` }),
      h("button", { type: "button", class: "btn secondary", "data-action": "notify-permission", text: "Allow desktop notifications" }),
      h("p", { class: "hint", text: "Quiet hours keep the in-app list and skip sound and desktop alerts. If the browser has no notification API, the button explains that." }),
    ]),
    h("section", { class: "panel" }, [
      h("h2", { text: "Sound" }),
      h("label", { class: "field" }, [
        h("span", { text: "Ambient sound" }),
        h("select", { name: "ambient" }, AMBIENTS.map((item) => h("option", { value: item, selected: settings.ambient === item, text: item === "cafe" ? "Café" : item[0].toUpperCase() + item.slice(1) }))),
      ]),
      h("label", { class: "field" }, [
        h("span", { text: "Volume" }),
        h("input", { name: "ambientVolume", type: "range", min: "0", max: "1", step: "0.05", value: String(settings.ambientVolume) }),
      ]),
      audioOk ? h("p", { class: "hint", text: "Rain, forest, café, and white noise are generated in the browser. There is no audio file to download." }) : h("p", { class: "field-error", text: "This browser cannot play generated sound." }),
    ]),
    h("section", { class: "panel" }, [
      h("h2", { text: "Appearance" }),
      h("fieldset", {}, [
        h("legend", { text: "Theme" }),
        ...THEMES.map((theme) => h("label", { class: "check" }, [
          h("input", { type: "radio", name: "theme", value: theme, checked: settings.theme === theme }),
          h("span", { text: theme[0].toUpperCase() + theme.slice(1) }),
        ])),
      ]),
      h("label", { class: "field" }, [
        h("span", { text: "Accent" }),
        h("select", { name: "accent" }, ACCENTS.map((accent) => h("option", { value: accent, selected: settings.accent === accent, text: accent[0].toUpperCase() + accent.slice(1) }))),
      ]),
      h("fieldset", {}, [
        h("legend", { text: "Density" }),
        ...DENSITIES.map((density) => h("label", { class: "check" }, [
          h("input", { type: "radio", name: "density", value: density, checked: settings.density === density }),
          h("span", { text: density[0].toUpperCase() + density.slice(1) }),
        ])),
      ]),
      h("fieldset", {}, [
        h("legend", { text: "Motion" }),
        h("label", { class: "check" }, [h("input", { type: "radio", name: "reducedMotion", value: "system", checked: settings.reducedMotion === "system" }), h("span", { text: "Follow system" })]),
        h("label", { class: "check" }, [h("input", { type: "radio", name: "reducedMotion", value: "reduce", checked: settings.reducedMotion === "reduce" }), h("span", { text: "Reduce motion" })]),
      ]),
      h("label", { class: "field" }, [
        h("span", { text: "Week starts on" }),
        h("select", { name: "weekStartsOn" }, [
          h("option", { value: "1", selected: settings.weekStartsOn === 1, text: "Monday" }),
          h("option", { value: "0", selected: settings.weekStartsOn === 0, text: "Sunday" }),
        ]),
      ]),
    ]),
    h("section", { class: "panel" }, [
      h("h2", { text: "Data on this browser" }),
      h("div", { class: "row-actions" }, [
        h("button", { type: "submit", class: "btn", text: "Save settings" }),
        h("button", { type: "button", class: "btn secondary", "data-action": "export-data", text: "Export" }),
        h("button", { type: "button", class: "btn secondary", "data-action": "import-data", text: "Import" }),
        h("button", { type: "button", class: "btn secondary", "data-action": "clear-completed", text: "Clear completed tasks" }),
        h("button", { type: "button", class: "btn danger", "data-action": "reset-data", text: "Reset workspace" }),
      ]),
      h("p", { id: "settings-status", role: "status", class: "hint", text: "Changes stay on this device until you save." }),
      h("input", { id: "import-file", type: "file", accept: "application/json", hidden: "true" }),
    ]),
  ]);
}

function numberField(name, label, value, min, max) {
  return h("label", { class: "field" }, [
    h("span", { text: label }),
    h("input", { name, type: "number", min: String(min), max: String(max), step: "1", value: String(value), required: "true" }),
  ]);
}

function checkField(name, label, checked) {
  return h("label", { class: "check" }, [h("input", { type: "checkbox", name, checked }), h("span", { text: label })]);
}

function renderView() {
  if (route.name === "today") return renderToday();
  if (route.name === "tasks") return renderTasks();
  if (route.name === "projects") return renderProjects();
  if (route.name === "schedule") return renderSchedule();
  if (route.name === "notes") return renderNotes();
  if (route.name === "statistics") return renderStats();
  if (route.name === "settings") return renderSettings();
  return renderFocus();
}

function renderBanner() {
  const banner = document.querySelector("#storage-banner");
  banner.replaceChildren();
  if (!storageError) {
    banner.hidden = true;
    return;
  }
  banner.hidden = false;
  const message = storageError === "corrupt"
    ? "Saved workspace data could not be read. This tab is showing an empty workspace so nothing crashes."
    : "This browser can't store the workspace. You can keep working in this tab. A reload will clear it.";
  banner.append(h("p", { text: message }));
  if (rawBackup) banner.append(h("button", { type: "button", class: "btn secondary", "data-action": "download-backup", text: "Download unreadable backup" }));
  banner.append(h("button", { type: "button", class: "btn", "data-action": "reset-data", text: "Start fresh" }));
}

function renderSidebar() {
  document.body.classList.toggle("nav-open", navOpen);
  document.querySelector("#backdrop").hidden = !navOpen;
  document.querySelector("#menu-button").setAttribute("aria-expanded", navOpen ? "true" : "false");
  for (const link of document.querySelectorAll(".side-nav a, .bottom-nav a")) {
    const name = (link.getAttribute("href") || "").replace("#/", "");
    if (name === route.name) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const list = document.querySelector("#project-list");
  const open = state.projects.filter((project) => !project.archived);
  list.replaceChildren(...(open.length ? open.map((project) => {
    const count = state.tasks.filter((task) => task.projectId === project.id && task.status === "active").length;
    return h("li", {}, [h("a", { href: `#/projects/${project.id}`, "aria-current": route.name === "projects" && route.id === project.id ? "page" : null }, [
      h("span", { class: "swatch", "data-color": project.color, "aria-hidden": "true" }),
      h("span", { class: "project-name", text: project.name }),
      h("span", { class: "count", text: String(count) }),
    ])]);
  }) : [h("li", { class: "hint", text: "No projects yet." })]));
}

function renderNotifications() {
  const button = document.querySelector("#notifications");
  const unread = unreadCount(state);
  button.textContent = unread ? `Notifications, ${unread} unread` : "Notifications";
  button.setAttribute("aria-expanded", notifyOpen ? "true" : "false");
  const panel = document.querySelector("#notify-panel");
  panel.hidden = !notifyOpen;
  if (!notifyOpen) return;
  const items = state.notifications.map((item) => h("li", { class: item.read ? "" : "is-unread" }, [
    h("strong", { text: item.title }),
    item.read ? h("span", { class: "unread-label", text: " Read" }) : h("span", { class: "unread-label", text: " Unread" }),
    h("p", { class: "meta", text: `${item.body} · ${new Date(item.createdAt).toLocaleString()}` }),
    h("div", { class: "row-actions" }, [
      h("button", { type: "button", class: "btn ghost", "data-action": "notify-read", "data-id": item.id, text: item.read ? "Mark unread" : "Mark read" }),
      h("button", { type: "button", class: "btn ghost", "data-action": "notify-dismiss", "data-id": item.id, text: "Dismiss" }),
    ]),
  ]));
  panel.replaceChildren(
    h("div", { class: "row-actions" }, [
      h("h2", { text: "Notifications" }),
      h("button", { type: "button", class: "btn ghost", "data-action": "notify-clear", text: "Clear all" }),
      h("a", { href: "#/settings", text: "Notification settings" }),
    ]),
    state.notifications.length ? h("ul", {}, items) : h("p", { class: "hint", text: "No notifications." }),
  );
}

function renderSearch() {
  const input = document.querySelector("#search");
  const box = document.querySelector("#search-results");
  const query = input.value.trim();
  if (!query) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  const results = searchWorkspace(state, query);
  box.hidden = false;
  box.replaceChildren(...(results.length ? results.map((result) => h("button", {
    type: "button",
    role: "option",
    "data-action": "search-open",
    "data-type": result.type,
    "data-id": result.id,
    text: `${result.title} — ${result.detail}`,
  })) : [h("p", { class: "hint", text: "No matches." })]));
}

function render() {
  applyTheme();
  route = parseRoute();
  document.querySelector("#boot-status").hidden = true;
  document.querySelector("#today-date").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  document.querySelector("#view-title").textContent = VIEW_TITLES[route.name];
  document.title = `${VIEW_TITLES[route.name]} · Caveman Focus`;
  document.body.classList.toggle("focus-mode", document.body.classList.contains("focus-mode") && route.name === "focus");
  document.querySelector("#view").replaceChildren(renderView());
  renderSidebar();
  renderBanner();
  renderNotifications();
  renderSearch();
  lastCastKey = "";
  paintClock();
}

function openModal(title, body, actions) {
  const modal = document.querySelector("#modal");
  const form = h("form", { id: "modal-form", method: "dialog" }, [
    h("h2", { id: "modal-title", text: title }),
    body,
    h("div", { class: "dialog-actions" }, actions),
  ]);
  modal.replaceChildren(form);
  modal.setAttribute("aria-labelledby", "modal-title");
  if (!modal.open) modal.showModal();
  modal.querySelector("input, select, textarea, button")?.focus();
  return form;
}

function closeModal() {
  const modal = document.querySelector("#modal");
  if (modal.open) modal.close();
}

function confirmDialog({ title, message, confirmLabel, danger }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      modalResolver = null;
      closeModal();
      resolve(value);
    };
    modalResolver = () => finish(false);
    openModal(title, h("p", { text: message }), [
      h("button", { type: "button", class: "btn ghost", text: "Cancel", onclick: () => finish(false) }),
      h("button", { type: "button", class: danger ? "btn danger" : "btn", text: confirmLabel, onclick: () => finish(true) }),
    ]);
  });
}

function fieldError(input, message) {
  input.setAttribute("aria-invalid", "true");
  const note = h("span", { class: "field-error", text: message });
  input.closest("label")?.append(note);
}

function taskForm(task, projectId, assign) {
  const value = task || { title: "", description: "", dueDate: "", dueTime: "", priority: "medium", projectId: projectId || "", tags: [], estimatedSessions: 1, subtasks: [] };
  const form = openModal(task ? "Edit task" : "New task", h("div", {}, [
    labeled("Title", h("input", { name: "title", required: "true", maxlength: "160", value: value.title })),
    labeled("Description", textarea("description", value.description)),
    labeled("Due date", h("input", { name: "dueDate", type: "date", value: value.dueDate })),
    labeled("Due time", h("input", { name: "dueTime", type: "time", value: value.dueTime })),
    labeled("Priority", h("select", { name: "priority" }, PRIORITIES.map((item) => h("option", { value: item, selected: value.priority === item, text: item })))),
    labeled("Project", h("select", { name: "projectId" }, [h("option", { value: "", text: "No project" }), ...state.projects.filter((project) => !project.archived || project.id === value.projectId).map((project) => h("option", { value: project.id, selected: value.projectId === project.id, text: project.name }))])),
    labeled("Tags", h("input", { name: "tags", value: value.tags.join(", "), placeholder: "comma separated" })),
    labeled("Estimated sessions", h("input", { name: "estimatedSessions", type: "number", min: "1", max: "48", step: "1", value: String(value.estimatedSessions) })),
    labeled("Subtasks, one per line", textarea("subtasks", value.subtasks.map((sub) => sub.title).join("\n"))),
  ]), [
    h("button", { type: "button", class: "btn ghost", "data-action": "close-modal", text: "Cancel" }),
    h("button", { type: "submit", class: "btn", text: "Save task" }),
  ]);
  form.dataset.taskId = task?.id || "";
  form.dataset.assign = assign ? "true" : "false";
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const subtasks = String(data.get("subtasks") || "").split("\n").map((title) => ({ title })).filter((sub) => sub.title.trim());
    const input = {
      title: String(data.get("title") || ""),
      description: String(data.get("description") || ""),
      dueDate: String(data.get("dueDate") || ""),
      dueTime: String(data.get("dueTime") || ""),
      priority: String(data.get("priority") || "medium"),
      projectId: String(data.get("projectId") || ""),
      tags: String(data.get("tags") || ""),
      estimatedSessions: Number.parseInt(String(data.get("estimatedSessions") || ""), 10),
      subtasks,
    };
    const now = Date.now();
    const result = task ? updateTask(state, task.id, input, now, ids()) : addTask(state, input, now, ids());
    form.querySelectorAll(".field-error").forEach((node) => node.remove());
    if (!result.ok) {
      for (const [key, message] of Object.entries(result.errors)) {
        const control = form.elements[key] || form.elements.title;
        if (control) fieldError(control, message);
      }
      return;
    }
    let next = result.state;
    if (!task && assign) next = setActiveTask(next, result.task.id, now).state;
    closeModal();
    commit(next, task ? "Task updated" : assign ? "Task created and selected" : "Task created");
    if (!task && !assign) location.hash = `#/tasks/${result.task.id}`;
  });
}

function labeled(text, control) {
  return h("label", { class: "field" }, [h("span", { text }), control]);
}

function textarea(name, value) {
  const node = h("textarea", { name });
  node.value = value || "";
  return node;
}

function projectForm(project) {
  const value = project || { name: "", description: "", color: "olive" };
  const form = openModal(project ? "Edit project" : "New project", h("div", {}, [
    labeled("Name", h("input", { name: "name", required: "true", maxlength: "80", value: value.name })),
    labeled("Description", textarea("description", value.description)),
    labeled("Color", h("select", { name: "color" }, PROJECT_COLORS.map((color) => h("option", { value: color, selected: value.color === color, text: color })))),
  ]), [
    h("button", { type: "button", class: "btn ghost", "data-action": "close-modal", text: "Cancel" }),
    h("button", { type: "submit", class: "btn", text: "Save project" }),
  ]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const input = { name: String(data.get("name") || ""), description: String(data.get("description") || ""), color: String(data.get("color") || "olive") };
    const result = project ? updateProject(state, project.id, input, Date.now()) : addProject(state, input, Date.now(), ids());
    form.querySelectorAll(".field-error").forEach((node) => node.remove());
    if (!result.ok) {
      fieldError(form.elements.name, result.errors.name || "Check the project.");
      return;
    }
    closeModal();
    commit(result.state, project ? "Project updated" : "Project created");
    if (!project) location.hash = `#/projects/${result.project.id}`;
  });
}

function pickTask() {
  const tasks = state.tasks.filter((task) => task.status === "active");
  openModal("Choose a task", tasks.length ? h("div", { class: "layout" }, tasks.map((task) => h("button", { type: "button", class: "btn secondary", "data-action": "assign-task", "data-id": task.id, text: task.title }))) : h("p", { text: "No active tasks yet." }), [
    h("button", { type: "button", class: "btn", "data-action": "create-assign", text: "Create and assign" }),
    h("button", { type: "button", class: "btn ghost", "data-action": "close-modal", text: "Cancel" }),
  ]);
}

async function onClick(event) {
  const el = event.target.closest("[data-action]");
  if (!el) {
    if (event.target.id === "backdrop") { navOpen = false; render(); }
    return;
  }
  const action = el.dataset.action;
  const id = el.dataset.id || "";
  const now = Date.now();
  if (action === "toggle-menu") { navOpen = !navOpen; render(); return; }
  if (action === "close-modal") { closeModal(); return; }
  if (action === "add-project" || action === "edit-project") { projectForm(action === "edit-project" ? projectById(id) : null); return; }
  if (action === "add-task" || action === "edit-task" || action === "create-assign") {
    taskForm(action === "edit-task" ? taskById(id) : null, el.dataset.project || "", action === "create-assign");
    return;
  }
  if (action === "open-task") { location.hash = `#/tasks/${id}`; return; }
  if (action === "filter") { taskFilter = el.dataset.filter; render(); return; }
  if (action === "filter-project") {
    taskProject = id;
    taskFilter = "all";
    location.hash = "#/tasks";
    render();
    return;
  }
  if (action === "toggle-archived") { showArchived = !showArchived; render(); return; }
  if (action === "complete-task") { commit(completeTask(state, id, now), "Task completed"); return; }
  if (action === "reopen-task") { commit(reopenTask(state, id, now), "Task reopened"); return; }
  if (action === "postpone-task") { commit(postponeTask(state, id, now), "Task postponed"); return; }
  if (action === "duplicate-task") {
    const result = duplicateTask(state, id, now, ids());
    if (result.ok) commit(result.state, "Task duplicated");
    return;
  }
  if (action === "delete-task") {
    const task = taskById(id);
    if (!task) return;
    if (await confirmDialog({ title: "Delete this task?", message: `“${task.title}” will be removed from this browser.`, confirmLabel: "Delete task", danger: true })) {
      if (location.hash === `#/tasks/${id}`) location.hash = "#/tasks";
      commit(deleteTask(state, id, now), "Task deleted");
    }
    return;
  }
  if (action === "move-task") {
    const idsVisible = [...document.querySelectorAll("#task-list [data-task-id], .today-grid [data-task-id]")].map((row) => row.dataset.taskId);
    const scope = idsVisible.filter((item, index) => idsVisible.indexOf(item) === index);
    commit(moveTask(state, id, el.dataset.direction, scope.length ? scope : visibleTasks().map((task) => task.id), now), "");
    return;
  }
  if (action === "toggle-sub") {
    commit(toggleSubtask(state, id, el.dataset.sub, now), "");
    return;
  }
  if (action === "start" || action === "pause") { toggleTimer(); return; }
  if (action === "reset") { await onReset(); return; }
  if (action === "discard") { await onDiscard(); return; }
  if (action === "skip") {
    const result = skipTimer(state, now, ids());
    if (result.ok) commit(result.state, "Period skipped");
    return;
  }
  if (action === "mode") { await onMode(el.dataset.mode); return; }
  if (action === "choice") { onChoice(el.dataset.choice); return; }
  if (action === "enter-focus") { await enterFocusMode(); return; }
  if (action === "exit-focus") { exitFocusMode(); return; }
  if (action === "pick-task") { pickTask(); return; }
  if (action === "assign-task") { closeModal(); await assignTask(id); return; }
  if (action === "clear-task") { await assignTask(""); return; }
  if (action === "start-focus") { await startFocusOn(id); return; }
  if (action === "archive-project") {
    const project = projectById(id);
    commit(archiveProject(state, id, !project.archived, now), project.archived ? "Project restored" : "Project archived");
    return;
  }
  if (action === "delete-project") {
    const project = projectById(id);
    if (await confirmDialog({ title: "Delete this project?", message: `“${project.name}” is removed. Its tasks stay, without a project.`, confirmLabel: "Delete project", danger: true })) {
      if (location.hash === `#/projects/${id}`) location.hash = "#/projects";
      commit(deleteProject(state, id, now), "Project deleted");
    }
    return;
  }
  if (action === "add-note") {
    const result = addNote(state, { title: "Untitled note", body: "" }, now, ids());
    if (!result.ok) { toast("The note list is full."); return; }
    commit(result.state, "Note created");
    location.hash = `#/notes/${result.note.id}`;
    return;
  }
  if (action === "delete-note") {
    if (await confirmDialog({ title: "Delete this note?", message: "The note is removed from this browser.", confirmLabel: "Delete note", danger: true })) {
      location.hash = "#/notes";
      commit(deleteNote(state, id, now), "Note deleted");
    }
    return;
  }
  if (action === "delete-block") {
    if (await confirmDialog({ title: "Remove this block?", message: "The planned block is deleted. Recorded sessions stay.", confirmLabel: "Remove", danger: true })) {
      commit(deleteBlock(state, id, now), "Block removed");
    }
    return;
  }
  if (action === "delete-session") {
    if (await confirmDialog({ title: "Remove this session?", message: "It leaves the history. A completed focus session also reduces that task's session count.", confirmLabel: "Remove", danger: true })) {
      commit(deleteSession(state, id, now), "Session removed");
    }
    return;
  }
  if (action === "schedule-prev" || action === "schedule-next" || action === "schedule-today") {
    scheduleDate = action === "schedule-today" ? localDate(now) : shiftDate(scheduleDate, action === "schedule-next" ? 1 : -1);
    render();
    return;
  }
  if (action === "load-sample") {
    if (state.tasks.length || state.projects.length || state.notes.length) {
      if (!await confirmDialog({ title: "Replace this workspace with the sample?", message: "Current tasks, notes, and history on this browser will be replaced.", confirmLabel: "Load sample", danger: true })) return;
    }
    commit(sampleWorkspace(now), "Sample workspace loaded");
    return;
  }
  if (action === "export-data") { exportData(); return; }
  if (action === "import-data") { document.querySelector("#import-file").click(); return; }
  if (action === "download-backup") { downloadText("caveman-focus-backup.txt", rawBackup); return; }
  if (action === "reset-data") { await resetWorkspace(); return; }
  if (action === "clear-completed") {
    if (await confirmDialog({ title: "Clear completed tasks?", message: "Completed tasks are deleted. Session history stays.", confirmLabel: "Clear", danger: true })) {
      commit({ ...state, tasks: state.tasks.filter((task) => task.status !== "completed"), updatedAt: now }, "Completed tasks cleared");
    }
    return;
  }
  if (action === "notify-permission") { await requestNotifications(); return; }
  if (action === "notify-read") { commit(markNotification(state, id, !state.notifications.find((item) => item.id === id)?.read, now), ""); return; }
  if (action === "notify-dismiss") { commit(dismissNotification(state, id, now), ""); return; }
  if (action === "notify-clear") { commit(clearNotifications(state, now), "Notifications cleared"); return; }
  if (action === "search-open") {
    const type = el.dataset.type;
    location.hash = type === "project" ? `#/projects/${id}` : type === "note" ? `#/notes/${id}` : `#/tasks/${id}`;
    document.querySelector("#search").value = "";
    render();
  }
}

function shiftDate(date, days) {
  const [year, month, day] = date.split("-").map(Number);
  return localDate(new Date(year, month - 1, day + days).getTime());
}

function toggleTimer() {
  const now = Date.now();
  if (state.timer.awaitingChoice) {
    toast("Choose what to do with the finished period first.");
    location.hash = "#/focus";
    return;
  }
  if (state.timer.status === "running") {
    const result = pauseTimer(state, now, ids());
    commit(result.state, result.event?.type === "completed" ? "" : "Session paused");
    if (result.event?.type === "completed") onTimerEvent(result.event);
    return;
  }
  const mode = state.timer.mode;
  const result = startTimer(state, now, ids());
  if (!result.ok) { toast("Choose what to do with the finished period first."); return; }
  commit(result.state, result.event?.type === "resumed" ? "Session resumed" : `${modeLabel(mode)} started`);
}

async function onReset() {
  const active = state.timer.status === "running" || state.timer.status === "paused";
  if (state.settings.confirmReset && active) {
    if (!await confirmDialog({ title: "Reset the timer?", message: "The current period returns to its full length and is not recorded.", confirmLabel: "Reset timer", danger: true })) return;
  }
  commit(resetTimer(state, Date.now()), "Timer reset");
}

async function onDiscard() {
  const active = state.timer.status === "running" || state.timer.status === "paused";
  if (active) {
    if (!await confirmDialog({ title: "Discard this session?", message: "Time already spent is saved as stopped and does not count as a completed focus session.", confirmLabel: "Discard", danger: true })) return;
  }
  const result = discardTimer(state, Date.now(), ids());
  commit(result.state, result.recorded ? "Session discarded" : "Timer reset");
}

async function onMode(mode) {
  const active = state.timer.status === "running" || state.timer.status === "paused";
  if (active) {
    if (!await confirmDialog({ title: "Switch mode?", message: "The current period will be discarded first.", confirmLabel: "Switch mode", danger: true })) return;
    state = discardTimer(state, Date.now(), ids()).state;
  }
  const result = switchMode(state, mode, Date.now());
  if (result.ok) commit(result.state, `${modeLabel(mode)} selected`);
}

function onChoice(choice) {
  const note = document.querySelector("#completion-note");
  let next = state;
  const sessionId = next.sessions[0]?.id;
  if (note && sessionId) next = setSessionNote(next, sessionId, note.value, Date.now());
  const result = chooseNext(next, choice, Date.now(), ids());
  if (!result.ok) return;
  const message = choice === "stop" ? "Stopped for now" : choice === "extend" ? "Break extended" : choice === "again" ? "Focus continued" : choice === "focus" ? "Focus started" : "Break started";
  commit(result.state, message);
}

async function assignTask(taskId) {
  const active = state.timer.status === "running" || state.timer.status === "paused";
  if (active && state.timer.activeTaskId && taskId && state.timer.activeTaskId !== taskId) {
    if (!await confirmDialog({ title: "Change the active task?", message: "The rest of this period will be recorded on the new task.", confirmLabel: "Change task" })) return;
  }
  const result = setActiveTask(state, taskId, Date.now());
  if (!result.ok) { toast("That task is no longer available."); return; }
  commit(result.state, taskId ? "Task selected" : "Task cleared");
}

async function startFocusOn(taskId) {
  const now = Date.now();
  const active = state.timer.status === "running" || state.timer.status === "paused";
  if (active && state.timer.mode !== "focus") {
    const selected = setActiveTask(state, taskId, now);
    commit(selected.state, "Task selected for the next focus session");
    return;
  }
  if (active && state.timer.activeTaskId && state.timer.activeTaskId !== taskId) {
    if (!await confirmDialog({ title: "Change the active task?", message: "This focus period will continue on the new task.", confirmLabel: "Change task" })) return;
  }
  let next = state;
  if (next.timer.awaitingChoice) next = chooseNext(next, "focus", now, ids()).state;
  else if (!active && next.timer.mode !== "focus") next = switchMode(next, "focus", now).state;
  next = setActiveTask(next, taskId, now).state;
  if (next.timer.status !== "running") next = startTimer(next, now, ids()).state;
  commit(next, "Focus started");
  location.hash = "#/focus";
}

async function enterFocusMode() {
  document.body.classList.add("focus-mode");
  if (location.hash !== "#/focus") location.hash = "#/focus";
  if (document.documentElement.requestFullscreen) {
    try { await document.documentElement.requestFullscreen(); } catch { /* In-app focus mode stays on. */ }
  }
  render();
  announce("Distraction-free focus mode");
}

function exitFocusMode() {
  document.body.classList.remove("focus-mode");
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  render();
}

function onSubmit(event) {
  const form = event.target;
  if (form.id === "search-form") {
    event.preventDefault();
    const first = document.querySelector("#search-results [data-action='search-open']");
    first?.click();
    return;
  }
  if (form.id === "quick-add") {
    event.preventDefault();
    const title = new FormData(form).get("title");
    const result = addTask(state, { title: String(title || ""), estimatedSessions: 1, priority: "medium", dueDate: localDate(Date.now()) }, Date.now(), ids());
    if (!result.ok) { toast(result.errors.title || "Could not add that task."); return; }
    commit(result.state, "Task created");
    return;
  }
  if (form.id === "block-form") {
    event.preventDefault();
    const data = new FormData(form);
    const result = addBlock(state, {
      date: String(data.get("date") || ""),
      start: String(data.get("start") || ""),
      end: String(data.get("end") || ""),
      kind: String(data.get("kind") || "focus"),
      title: String(data.get("title") || ""),
      taskId: String(data.get("taskId") || ""),
    }, Date.now(), ids());
    const error = document.querySelector("#block-error");
    if (!result.ok) {
      error.hidden = false;
      error.textContent = Object.values(result.errors)[0];
      return;
    }
    commit(result.state, "Block added");
    return;
  }
  if (form.id === "settings-form") {
    event.preventDefault();
    saveSettings(form);
  }
}

function saveSettings(form) {
  const data = new FormData(form);
  const integer = (name) => Number.parseInt(String(data.get(name) || ""), 10);
  const patch = {
    focusMinutes: integer("focusMinutes"),
    shortBreakMinutes: integer("shortBreakMinutes"),
    longBreakMinutes: integer("longBreakMinutes"),
    longBreakEvery: integer("longBreakEvery"),
    dailyGoalMinutes: integer("dailyGoalMinutes"),
    autoStartBreaks: data.get("autoStartBreaks") === "on",
    autoStartFocus: data.get("autoStartFocus") === "on",
    confirmReset: data.get("confirmReset") === "on",
    completionSound: data.get("completionSound") === "on",
    sessionReminders: data.get("sessionReminders") === "on",
    breakReminders: data.get("breakReminders") === "on",
    taskReminders: data.get("taskReminders") === "on",
    quietHoursEnabled: data.get("quietHoursEnabled") === "on",
    quietStart: String(data.get("quietStart") || ""),
    quietEnd: String(data.get("quietEnd") || ""),
    ambient: String(data.get("ambient") || "none"),
    ambientVolume: Number(data.get("ambientVolume")),
    theme: String(data.get("theme") || "light"),
    accent: String(data.get("accent") || "forest"),
    density: String(data.get("density") || "comfortable"),
    reducedMotion: String(data.get("reducedMotion") || "system"),
    weekStartsOn: integer("weekStartsOn"),
  };
  const result = updateSettings(state, patch, Date.now());
  if (!result.ok) {
    const status = document.querySelector("#settings-status");
    status.textContent = Object.values(result.errors)[0];
    announce(status.textContent);
    return;
  }
  state = result.state;
  persist();
  syncAmbient();
  render();
  const status = document.querySelector("#settings-status");
  if (status) status.textContent = "Settings saved";
  announce("Settings saved");
}

function syncAmbient() {
  if (ambient) { ambient.stop(); ambient = null; }
  if (state.settings.ambient === "none") return;
  ambient = createAmbient(state.settings.ambient);
  if (!ambient.supported) { toast("Ambient sound isn't available in this browser."); return; }
  ambient.setVolume(state.settings.ambientVolume);
  ambient.start();
}

function onInput(event) {
  if (event.target.id === "search") { renderSearch(); return; }
  if (event.target.id === "completion-note") { completionDraft = event.target.value; return; }
  const editor = event.target.closest("#note-editor");
  if (!editor) return;
  const id = editor.dataset.id;
  const patch = {};
  if (event.target.id === "note-title") patch.title = event.target.value;
  if (event.target.id === "note-body") patch.body = event.target.value;
  if (!Object.keys(patch).length) return;
  state = updateNote(state, id, patch, Date.now());
  persist();
  setNoteStatus("Saving…");
  clearTimeout(noteSaveTimer);
  noteSaveTimer = setTimeout(() => setNoteStatus("Saved"), 450);
}

function setNoteStatus(text) {
  const status = document.querySelector("#note-status");
  if (status) status.textContent = text;
}

function onChange(event) {
  if (event.target.id === "task-sort") { taskSort = event.target.value; render(); return; }
  if (event.target.id === "task-project") { taskProject = event.target.value; render(); return; }
  if (event.target.id === "note-task" || event.target.id === "note-session") {
    const editor = event.target.closest("#note-editor");
    const patch = event.target.id === "note-task" ? { taskId: event.target.value } : { sessionId: event.target.value };
    state = updateNote(state, editor.dataset.id, patch, Date.now());
    persist();
    setNoteStatus("Saved");
    announce("Note saved");
    return;
  }
  if (event.target.id === "import-file" && event.target.files?.[0]) importFile(event.target.files[0]);
}

function onKey(event) {
  const typing = event.target.closest("input, textarea, select, [contenteditable='true']");
  if (event.key === "Escape") {
    if (document.querySelector("#modal").open) return;
    if (navOpen) { navOpen = false; render(); return; }
    if (notifyOpen) { notifyOpen = false; render(); return; }
    if (document.body.classList.contains("focus-mode")) { exitFocusMode(); return; }
    if (document.querySelector("#search").value) { document.querySelector("#search").value = ""; renderSearch(); }
    return;
  }
  if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.closest("button, a, summary")) return;
  if (event.key === " " && !event.repeat) { event.preventDefault(); toggleTimer(); }
  if ((event.key === "n" || event.key === "N") && !event.repeat) { event.preventDefault(); taskForm(null, "", false); }
}

function onDragStart(event) {
  const row = event.target.closest("#task-list [data-task-id]");
  if (!row || taskSort !== "manual") return;
  dragId = row.dataset.taskId;
  event.dataTransfer?.setData("text/plain", dragId);
  event.dataTransfer.effectAllowed = "move";
}

function onDragOver(event) {
  if (taskSort === "manual" && event.target.closest("#task-list [data-task-id]")) event.preventDefault();
}

function onDrop(event) {
  const row = event.target.closest("#task-list [data-task-id]");
  if (!row || !dragId || taskSort !== "manual") return;
  event.preventDefault();
  const order = [...document.querySelectorAll("#task-list [data-task-id]")].map((item) => item.dataset.taskId);
  const from = order.indexOf(dragId);
  const to = order.indexOf(row.dataset.taskId);
  if (from < 0 || to < 0 || from === to) return;
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved);
  dragId = "";
  commit(reorderTasks(state, order, Date.now()), "Order saved");
}

function exportData() {
  const pretty = JSON.stringify(JSON.parse(serialize(state)), null, 2);
  downloadText("caveman-focus.json", pretty);
  toast("Workspace exported");
}

function downloadText(name, text) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = h("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importFile(file) {
  let text = "";
  try { text = await file.text(); } catch { toast("That file could not be read."); return; }
  const parsed = hydrate(text, Date.now());
  if (!parsed.ok) { toast("That file is not a Caveman Focus workspace."); return; }
  if (!await confirmDialog({ title: "Replace this workspace?", message: "Imported data replaces tasks, projects, notes, history, and settings in this browser.", confirmLabel: "Replace", danger: true })) return;
  commit(parsed.state, "Workspace restored");
}

async function resetWorkspace() {
  if (!await confirmDialog({ title: "Reset the workspace?", message: "Tasks, projects, notes, history, settings, and the timer on this browser will be cleared.", confirmLabel: "Reset everything", danger: true })) return;
  if (ambient) { ambient.stop(); ambient = null; }
  storageError = store?.available === false ? "storage-unavailable" : null;
  commit(createWorkspace(Date.now()), "Workspace reset");
}

async function requestNotifications() {
  if (typeof Notification === "undefined") { toast("Desktop notifications are not available in this browser."); return; }
  try {
    const result = await Notification.requestPermission();
    toast(result === "granted" ? "Desktop notifications allowed" : result === "denied" ? "Desktop notifications are blocked" : "Desktop notifications were dismissed");
  } catch {
    toast("Desktop notifications could not be requested.");
  }
  render();
}

function bind() {
  document.body.addEventListener("click", (event) => { onClick(event); });
  document.body.addEventListener("submit", onSubmit);
  document.body.addEventListener("input", onInput);
  document.body.addEventListener("change", onChange);
  document.addEventListener("keydown", onKey);
  document.addEventListener("dragstart", onDragStart);
  document.addEventListener("dragover", onDragOver);
  document.addEventListener("drop", onDrop);
  window.addEventListener("hashchange", () => { navOpen = false; render(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && document.body.classList.contains("focus-mode")) {
      document.body.classList.remove("focus-mode");
      render();
    }
  });
  document.querySelector("#modal").addEventListener("close", () => modalResolver?.());
  document.querySelector("#notifications").addEventListener("click", () => {
    notifyOpen = !notifyOpen;
    render();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (state.settings.theme === "system") applyTheme(); });
}

function boot() {
  scheduleDate = localDate(Date.now());
  try { store = browserStore(localStorage, STORAGE_KEY); }
  catch { store = { available: false, read() { return null; }, write() { throw new Error("storage-unavailable"); } }; }
  const loaded = loadState(store, Date.now(), ids());
  state = loaded.state;
  storageError = loaded.error;
  rawBackup = loaded.raw || "";
  if (!location.hash) history.replaceState(null, "", "#/focus");
  bind();
  render();
  if (loaded.event) onTimerEvent(loaded.event);
  setInterval(tick, 250);
}

boot();
