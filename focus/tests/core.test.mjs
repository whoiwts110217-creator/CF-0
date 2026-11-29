import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  addBlock, addNote, addProject, addSubtask, addTask, chooseNext, completeTask,
  createWorkspace, dailySummary, deleteNote, deleteProject, deleteSession, deleteTask,
  discardTimer, duplicateTask, filterTasks, formatClock, hydrate, inQuietHours, reorderTasks,
  localDate, moveTask, pauseTimer, postponeTask, progressRatio, reconcile, resetTimer,
  reopenTask, scanReminders, searchWorkspace, serialize, setActiveTask, setSessionNote,
  skipTimer, sortTasks, startTimer, streakCount, switchMode, timerRemaining, toggleSubtask,
  updateNote, updateProject, updateSettings, updateTask, weeklySummary, archiveProject,
  SCHEMA,
} from "../core.mjs";
import { browserStore, loadState, memoryStore, saveState } from "../store.mjs";
import { sampleWorkspace } from "../sample.mjs";
import { canUseAudio } from "../audio.mjs";
import { TILES, heroTiles, layoutCast } from "../characters.mjs";

const NOW = new Date(2026, 10, 29, 15, 0, 0, 0).getTime();
const minute = 60000;
let seq = 0;
const ctx = { id: (prefix) => `${prefix}-${++seq}` };
const fresh = () => {
  seq = 0;
  return createWorkspace(NOW);
};

function focusUntilDone(state, now) {
  const started = startTimer(state, now, ctx);
  return reconcile(started.state, now + started.state.timer.plannedMs, ctx);
}

test("timer starts, pauses, resumes, and resets without drifting", () => {
  let state = fresh();
  const started = startTimer(state, NOW, ctx);
  assert.equal(started.event.type, "started");
  assert.equal(started.state.timer.status, "running");
  assert.equal(started.state.timer.endsAt, NOW + 25 * minute);
  const later = NOW + 5 * minute;
  assert.equal(timerRemaining(started.state.timer, later), 20 * minute);
  const paused = pauseTimer(started.state, later, ctx);
  assert.equal(paused.state.timer.status, "paused");
  assert.equal(paused.state.timer.endsAt, null);
  assert.equal(timerRemaining(paused.state.timer, later + 10 * minute), 20 * minute);
  const resumed = startTimer(paused.state, later + 10 * minute, ctx);
  assert.equal(resumed.event.type, "resumed");
  assert.equal(resumed.state.timer.endsAt, later + 10 * minute + 20 * minute);
  const reset = resetTimer(resumed.state, later);
  assert.equal(reset.timer.status, "idle");
  assert.equal(reset.timer.remainingMs, 25 * minute);
  assert.equal(formatClock(90 * 1000), "01:30");
  assert.equal(progressRatio(started.state.timer, NOW + 12.5 * minute), 0.5);
});

test("a finished focus session is recorded and can start a break or continue", () => {
  let state = addTask(fresh(), { title: "Write", estimatedSessions: 2, priority: "medium" }, NOW, ctx).state;
  state = setActiveTask(state, state.tasks[0].id, NOW).state;
  const done = focusUntilDone(state, NOW);
  assert.equal(done.event.type, "completed");
  assert.equal(done.event.mode, "focus");
  assert.equal(done.state.sessions[0].status, "completed");
  assert.equal(done.state.sessions[0].durationMs, 25 * minute);
  assert.equal(done.state.tasks[0].completedSessions, 1);
  assert.equal(done.state.timer.awaitingChoice, true);
  assert.equal(done.state.timer.prompt, "focus-end");
  const broke = chooseNext(done.state, "break", NOW + 25 * minute, ctx);
  assert.equal(broke.state.timer.mode, "short");
  assert.equal(broke.state.timer.status, "running");
  assert.equal(broke.state.timer.activeTaskId, state.tasks[0].id);
  const again = chooseNext(done.state, "again", NOW + 25 * minute, ctx);
  assert.equal(again.state.timer.mode, "focus");
  assert.equal(again.state.timer.status, "running");
  const stopped = chooseNext(done.state, "stop", NOW + 25 * minute, ctx);
  assert.equal(stopped.state.timer.status, "idle");
  assert.equal(stopped.state.timer.activeTaskId, state.tasks[0].id);
});

test("long break arrives after the configured number of focus sessions", () => {
  let state = fresh();
  let now = NOW;
  for (let i = 0; i < 3; i += 1) {
    state = switchMode(state, "focus", now).state;
    const done = focusUntilDone(state, now);
    state = chooseNext(done.state, "break", now + 25 * minute, ctx).state;
    now += 30 * minute;
    state = pauseTimer(state, now, ctx).state;
    state = resetTimer(state, now);
  }
  state = switchMode(state, "focus", now).state;
  const fourth = focusUntilDone(state, now);
  assert.equal(fourth.state.timer.mode, "long");
  const started = chooseNext(fourth.state, "break", now + 25 * minute, ctx);
  assert.equal(started.state.timer.mode, "long");
  assert.equal(started.state.timer.focusSessionsInCycle, 0);
});

test("auto-start begins the next period and reload restores both running and paused timers", () => {
  let state = updateSettings(fresh(), { autoStartBreaks: true, autoStartFocus: true }, NOW).state;
  const done = focusUntilDone(state, NOW);
  assert.equal(done.event.autoStarted, true);
  assert.equal(done.state.timer.mode, "short");
  assert.equal(done.state.timer.status, "running");
  const saved = serialize(done.state);
  const restored = hydrate(saved, NOW + 25 * minute + 60000);
  const reconciled = reconcile(restored.state, NOW + 25 * minute + 60000, ctx);
  assert.equal(timerRemaining(reconciled.state.timer, NOW + 25 * minute + 60000), 4 * minute);
  const paused = pauseTimer(reconciled.state, NOW + 25 * minute + 60000, ctx).state;
  const roundTrip = loadState(memoryStore(serialize(paused)), NOW + 40 * minute, ctx);
  assert.equal(roundTrip.state.timer.status, "paused");
  assert.equal(roundTrip.state.timer.remainingMs, 4 * minute);
  assert.equal(roundTrip.source, "saved");
});

test("discard records a stopped session and skip leaves the task in place", () => {
  let state = addTask(fresh(), { title: "Sketch", estimatedSessions: 1, priority: "low" }, NOW, ctx).state;
  state = setActiveTask(state, state.tasks[0].id, NOW).state;
  state = startTimer(state, NOW, ctx).state;
  const discarded = discardTimer(state, NOW + 2 * minute, ctx);
  assert.equal(discarded.recorded, true);
  assert.equal(discarded.state.sessions[0].status, "stopped");
  assert.equal(discarded.state.tasks[0].completedSessions, 0);
  assert.equal(discarded.state.timer.status, "idle");
  const tiny = discardTimer(startTimer(fresh(), NOW, ctx).state, NOW + 200, ctx);
  assert.equal(tiny.recorded, false);
  assert.equal(tiny.state.sessions.length, 0);
  let skipping = startTimer(setActiveTask(fresh(), "", NOW).state, NOW, ctx).state;
  skipping = skipTimer(skipping, NOW + minute, ctx).state;
  assert.equal(skipping.timer.mode, "short");
  assert.equal(skipping.timer.activeTaskId, "");
});

test("tasks can be created, edited, completed, filtered, postponed, and deleted", () => {
  const today = localDate(NOW);
  let state = fresh();
  const bad = addTask(state, { title: "  ", estimatedSessions: 1, priority: "medium" }, NOW, ctx);
  assert.equal(bad.ok, false);
  assert.match(bad.errors.title, /title/i);
  state = addTask(state, { title: "Alpha", estimatedSessions: 1, priority: "high", dueDate: today, tags: "one, one, two" }, NOW, ctx).state;
  state = addTask(state, { title: "Beta", estimatedSessions: 2, priority: "low", dueDate: "2026-12-01" }, NOW, ctx).state;
  state = addTask(state, { title: "Gamma", estimatedSessions: 1, priority: "medium", dueDate: "2026-11-28" }, NOW, ctx).state;
  const alpha = state.tasks.find((task) => task.title === "Alpha");
  const edited = updateTask(state, alpha.id, { title: "Alpha revised", description: "Keep it short" }, NOW, ctx);
  assert.equal(edited.ok, true);
  assert.equal(edited.state.tasks.find((task) => task.id === alpha.id).tags.length, 2);
  state = completeTask(edited.state, alpha.id, NOW);
  assert.equal(state.tasks.find((task) => task.id === alpha.id).status, "completed");
  state = reopenTask(state, alpha.id, NOW);
  assert.equal(state.tasks.find((task) => task.id === alpha.id).status, "active");
  assert.deepEqual(filterTasks(state.tasks, "high", today).map((task) => task.title), ["Alpha revised"]);
  assert.deepEqual(filterTasks(state.tasks, "today", today).map((task) => task.title), ["Alpha revised"]);
  assert.deepEqual(filterTasks(state.tasks, "upcoming", today).map((task) => task.title), ["Beta"]);
  const postponed = postponeTask(state, alpha.id, NOW);
  assert.equal(postponed.tasks.find((task) => task.id === alpha.id).dueDate > today, true);
  const titles = sortTasks(state.tasks, "title").map((task) => task.title);
  assert.deepEqual(titles, ["Alpha revised", "Beta", "Gamma"]);
  state = deleteTask(state, alpha.id, NOW);
  assert.equal(state.tasks.some((task) => task.id === alpha.id), false);
  const extreme = addTask(fresh(), { title: "Too many", estimatedSessions: 99, priority: "medium" }, NOW, ctx);
  assert.equal(extreme.ok, false);
});

test("projects can be created, edited, archived, and used to filter tasks", () => {
  let state = addProject(fresh(), { name: "Garden", color: "olive", description: "Beds" }, NOW, ctx).state;
  const project = state.projects[0];
  state = addTask(state, { title: "Water", projectId: project.id, estimatedSessions: 1, priority: "medium" }, NOW, ctx).state;
  state = addTask(state, { title: "Other", estimatedSessions: 1, priority: "low" }, NOW, ctx).state;
  const inProject = state.tasks.filter((task) => task.projectId === project.id);
  assert.deepEqual(inProject.map((task) => task.title), ["Water"]);
  state = updateProject(state, project.id, { name: "Garden beds", color: "clay" }, NOW).state;
  assert.equal(state.projects[0].name, "Garden beds");
  state = archiveProject(state, project.id, true, NOW);
  assert.equal(state.projects[0].archived, true);
  state = deleteProject(state, project.id, NOW);
  assert.equal(state.projects.length, 0);
  assert.equal(state.tasks.find((task) => task.title === "Water").projectId, "");
  assert.equal(addProject(fresh(), { name: " " }, NOW, ctx).ok, false);
});

test("notes and settings survive a save and reload, including a storage failure", () => {
  let state = addNote(fresh(), { title: "Scratch", body: "First line" }, NOW, ctx).state;
  const note = state.notes[0];
  state = updateNote(state, note.id, { body: "First line\nSecond" }, NOW);
  const store = memoryStore();
  saveState(store, state);
  const loaded = loadState(store, NOW, ctx);
  assert.equal(loaded.state.notes[0].body, "First line\nSecond");
  const removed = deleteNote(loaded.state, note.id, NOW);
  assert.equal(removed.notes.length, 0);
  const invalid = updateSettings(fresh(), { focusMinutes: 0, shortBreakMinutes: 5 }, NOW);
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.focusMinutes);
  const savedSettings = updateSettings(fresh(), { focusMinutes: 40, theme: "dark", weekStartsOn: 0, completionSound: false }, NOW);
  assert.equal(savedSettings.ok, true);
  const holder = memoryStore();
  saveState(holder, savedSettings.state);
  assert.equal(loadState(holder, NOW).state.settings.focusMinutes, 40);
  assert.equal(loadState(holder, NOW).state.settings.theme, "dark");
  const blocked = memoryStore();
  blocked.available = false;
  assert.throws(() => saveState(blocked, fresh()), /storage-unavailable/);
  const missing = loadState(blocked, NOW);
  assert.equal(missing.error, "storage-unavailable");
  assert.equal(missing.state.schema, SCHEMA);
  const browser = browserStore({
    getItem() { throw new Error("denied"); },
    setItem() { throw new Error("denied"); },
    removeItem() { throw new Error("denied"); },
  }, "cf_focus_workspace_v1");
  assert.equal(browser.available, false);
  assert.equal(loadState(browser, NOW).error, "storage-unavailable");
});

test("corrupt storage and empty workspaces do not crash and sample data stays separate", () => {
  const corrupt = loadState(memoryStore("{"), NOW);
  assert.equal(corrupt.error, "corrupt");
  assert.equal(corrupt.state.tasks.length, 0);
  const empty = loadState(memoryStore(), NOW);
  assert.equal(empty.source, "empty");
  assert.equal(dailySummary(empty.state, NOW).focusMinutes, 0);
  const sample = sampleWorkspace(NOW);
  assert.ok(sample.tasks.length >= 4);
  assert.equal(createWorkspace(NOW).tasks.length, 0);
  assert.equal(JSON.stringify(sample).includes("<script>"), false);
  const hostile = addTask(fresh(), { title: "<script>alert(1)</script>", estimatedSessions: 1, priority: "high" }, NOW, ctx);
  assert.equal(hostile.ok, true);
  assert.equal(hostile.task.title.includes("<script>"), true);
  const parsed = hydrate(serialize(hostile.state), NOW);
  assert.equal(parsed.state.tasks[0].title, hostile.task.title);
});

test("statistics, reminders, schedule blocks, and quiet hours use local records", () => {
  let state = addProject(fresh(), { name: "Study", color: "sea" }, NOW, ctx).state;
  state = addTask(state, { title: "Read", projectId: state.projects[0].id, estimatedSessions: 1, priority: "high", dueDate: localDate(NOW), dueTime: "14:00" }, NOW, ctx).state;
  state = setActiveTask(state, state.tasks[0].id, NOW).state;
  state = focusUntilDone(state, NOW).state;
  state = setSessionNote(state, state.sessions[0].id, "Kept the question", NOW);
  const summary = dailySummary(state, NOW + 25 * minute);
  assert.equal(summary.focusMinutes, 25);
  assert.equal(summary.completedSessions, 1);
  assert.equal(streakCount(state, NOW + 25 * minute), 1);
  const week = weeklySummary(state, NOW);
  assert.equal(week.days.length, 7);
  assert.match(week.summary, /25 minutes/);
  const reminded = scanReminders(state, NOW, ctx);
  assert.equal(reminded.notifications.some((item) => item.kind === "task-due"), true);
  const again = scanReminders(reminded, NOW + minute, ctx);
  assert.equal(again.notifications.filter((item) => item.kind === "task-due").length, 1);
  state = addBlock(state, { date: localDate(NOW), start: "10:00", end: "10:30", kind: "focus", title: "Deep work" }, NOW, ctx).state;
  assert.equal(addBlock(state, { date: localDate(NOW), start: "11:00", end: "10:00", kind: "focus" }, NOW, ctx).ok, false);
  assert.equal(inQuietHours({ ...state.settings, quietHoursEnabled: true, quietStart: "22:00", quietEnd: "07:00" }, new Date(2026, 10, 29, 23, 0).getTime()), true);
  assert.equal(inQuietHours(state.settings, NOW), false);
  state = deleteSession(state, state.sessions[0].id, NOW);
  assert.equal(state.tasks[0].completedSessions, 0);
});

test("subtasks, duplication, and manual order are stable", () => {
  let state = addTask(fresh(), { title: "Parent", estimatedSessions: 1, priority: "medium", subtasks: [{ title: "One" }] }, NOW, ctx).state;
  const task = state.tasks[0];
  state = addSubtask(state, task.id, "Two", NOW, ctx).state;
  state = toggleSubtask(state, task.id, state.tasks[0].subtasks[0].id, NOW);
  assert.equal(state.tasks[0].subtasks[0].done, true);
  const copy = duplicateTask(state, task.id, NOW, ctx);
  assert.equal(copy.ok, true);
  assert.match(copy.task.title, /copy/);
  assert.equal(copy.task.subtasks.every((sub) => sub.done === false), true);
  const ids = sortTasks(copy.state.tasks, "manual").map((item) => item.id);
  const moved = moveTask(copy.state, ids[0], "down", ids, NOW);
  const nextIds = sortTasks(moved.tasks, "manual").map((item) => item.id);
  assert.equal(nextIds[1], ids[0]);
  const reordered = reorderTasks(moved, [nextIds[1], nextIds[0]], NOW);
  assert.equal(sortTasks(reordered.tasks, "manual")[0].id, nextIds[1]);
  assert.equal(searchWorkspace(moved, "parent").length >= 1, true);
});

test("break completion keeps the task and offers a return to focus", () => {
  let state = addTask(fresh(), { title: "Keep", estimatedSessions: 1, priority: "medium" }, NOW, ctx).state;
  state = setActiveTask(state, state.tasks[0].id, NOW).state;
  state = switchMode(state, "short", NOW).state;
  const done = focusUntilDone(state, NOW);
  assert.equal(done.event.mode, "short");
  assert.equal(done.state.timer.prompt, "break-end");
  assert.equal(done.state.timer.activeTaskId, state.tasks[0].id);
  const back = chooseNext(done.state, "focus", NOW + 5 * minute, ctx);
  assert.equal(back.state.timer.mode, "focus");
  assert.equal(back.state.timer.activeTaskId, state.tasks[0].id);
  const extended = chooseNext(done.state, "extend", NOW + 5 * minute, ctx);
  assert.equal(extended.state.timer.mode, "short");
  assert.equal(extended.state.timer.status, "running");
});

test("focus people are the Dreamkiller pixels, not new drawings", () => {
  const art = readFileSync(new URL("../../archive/concepts/dreamkiller/rom_v0_2/art.py", import.meta.url), "utf8");
  for (const [name, rows] of Object.entries(TILES)) {
    const block = art.slice(art.indexOf(`'${name}':[`));
    for (const row of rows) assert.ok(block.includes(`'${row}'`), `${name} missing ${row}`);
  }
  const idle = layoutCast("idle", "idle");
  const walking = layoutCast("focus", "walk");
  assert.notDeepEqual(heroTiles("idle"), heroTiles("walk"));
  assert.notDeepEqual(idle.dots, walking.dots);
  assert.deepEqual(layoutCast("complete", "idle").placed.map((piece) => piece.id), ["wayfarer", "pip", "player", "shade"]);
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="sidebar-cast"/);
  assert.match(html, /id="header-cast"/);
});

test("the page is a static workspace with the timer, views, and no new framework", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  for (const id of ["sidebar", "view", "search", "notifications", "session-chip", "timer-live", "status-live"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  for (const view of ["Today", "Tasks", "Focus", "Projects", "Schedule", "Notes", "Statistics", "Settings"]) {
    assert.match(html, new RegExp(view));
  }
  assert.match(html, /type="module" src="\.\/app\.mjs"/);
  assert.doesNotMatch(html, /react|tailwind|cdn\.|jquery/i);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /prefers-color-scheme:\s*dark/);
  assert.equal(canUseAudio({}), false);
});
