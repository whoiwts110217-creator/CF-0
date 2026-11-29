// Sample workspace used only when someone asks to explore. It is not written
// until that explicit action, and it is not mixed into an existing save.

import { addNote, addProject, addTask, createWorkspace } from "./core.mjs";

export function sampleWorkspace(now = Date.now()) {
  const day = new Date(now);
  const iso = (offset, hour, minute) => {
    const date = new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset, hour, minute, 0, 0);
    return date.getTime();
  };
  const date = (offset) => {
    const value = new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const dom = String(value.getDate()).padStart(2, "0");
    return `${value.getFullYear()}-${month}-${dom}`;
  };
  let state = createWorkspace(now);
  let seq = 0;
  const ctx = { id: (prefix) => `${prefix}-sample-${++seq}` };
  state = addProject(state, { name: "Writing", color: "olive", description: "Essays and notes for the public site." }, now, ctx).state;
  state = addProject(state, { name: "Home", color: "clay", description: "Errands and upkeep." }, now, ctx).state;
  state = addProject(state, { name: "Study", color: "sea", description: "Reading blocks with a clear stop time." }, now, ctx).state;
  const writing = state.projects[0].id;
  const home = state.projects[1].id;
  const study = state.projects[2].id;
  const tasks = [
    { title: "Draft the weekly update", projectId: writing, priority: "high", dueDate: date(0), dueTime: "16:00", estimatedSessions: 2, tags: ["writing"], description: "One page. Lead with what shipped." },
    { title: "Review open questions", projectId: writing, priority: "medium", dueDate: date(0), estimatedSessions: 1, tags: ["review"] },
    { title: "Grocery run", projectId: home, priority: "low", dueDate: date(1), dueTime: "18:00", estimatedSessions: 1, tags: ["errand"] },
    { title: "Read one chapter", projectId: study, priority: "medium", dueDate: date(0), estimatedSessions: 1, tags: ["reading"], subtasks: [{ title: "Mark one passage" }, { title: "Write a three-line note" }] },
    { title: "File last week's receipts", projectId: home, priority: "high", dueDate: date(-1), estimatedSessions: 1, tags: ["admin"] },
  ];
  for (const task of tasks) state = addTask(state, { description: "", ...task }, now, ctx).state;
  const focusTask = state.tasks.find((task) => task.title === "Draft the weekly update");
  state = addNote(state, { title: "Opening line", body: "Start with the result, then the limit.", taskId: focusTask.id }, now, ctx).state;
  state = {
    ...state,
    timer: { ...state.timer, activeTaskId: focusTask.id },
    sessions: [
      { id: "session-sample-1", mode: "focus", taskId: focusTask.id, projectId: writing, startedAt: iso(-1, 9, 0), endedAt: iso(-1, 9, 25), durationMs: 25 * 60000, status: "completed", note: "Outline only." },
      { id: "session-sample-2", mode: "focus", taskId: focusTask.id, projectId: writing, startedAt: iso(0, 8, 30), endedAt: iso(0, 8, 55), durationMs: 25 * 60000, status: "completed", note: "" },
    ],
    tasks: state.tasks.map((task) => task.id === focusTask.id ? { ...task, completedSessions: 2 } : task),
  };
  return state;
}
