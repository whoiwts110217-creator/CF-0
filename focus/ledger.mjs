// cf.attr.v1=Q0FWRU1BTiBGT0NVU3xLSUFSQSBMWU5OLVJPU0UuIFNNSVRI
// Plain list of the same data the camp uses.

import { addNote, addTask, completeTask, deleteTask, updateSettings } from "./core.mjs";

function h(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function renderLedger(root, state, camp, onChange) {
  const tasks = state.tasks || [];
  root.replaceChildren(
    h("h2", { text: "Quests" }),
    h("ul", {}, tasks.map((task) => h("li", {}, [
      h("span", { text: `${task.title} · ${task.status} · ${task.dueDate || "no due date"} · ${camp.meta?.[task.id]?.tier || "guess"}` }),
      task.status !== "completed" ? h("button", { type: "button", "data-complete": task.id, text: "Complete" }) : null,
      h("button", { type: "button", "data-delete": task.id, text: "Delete" }),
    ]))),
    h("form", { id: "ledger-quest" }, [
      h("label", {}, ["Title", h("input", { name: "title", required: "true", maxlength: "160" })]),
      h("label", {}, ["Due", h("input", { name: "dueDate", type: "date" })]),
      h("label", {}, ["Tier", h("select", { name: "tier" }, ["guess", "hypothesis", "evidence", "proof"].map((tier) => h("option", { value: tier, text: tier })))]),
      h("button", { type: "submit", text: "Add quest" }),
    ]),
    h("h2", { text: "Sessions" }),
    state.sessions?.length ? h("ul", {}, state.sessions.slice(0, 20).map((session) => h("li", { text: `${session.mode} · ${session.status} · ${Math.round(session.durationMs / 60000)} min` }))) : h("p", { text: "No sessions yet." }),
    h("h2", { text: "Notes" }),
    h("form", { id: "ledger-note" }, [
      h("label", {}, ["Note", h("input", { name: "body", required: "true", maxlength: "2000" })]),
      h("button", { type: "submit", text: "Save note" }),
    ]),
    h("ul", {}, (state.notes || []).slice(0, 12).map((note) => h("li", { text: `${note.title}: ${note.body}` }))),
    h("h2", { text: "Receipts" }),
    h("ul", {}, (camp.jobs || []).map((job) => h("li", { text: `${job.demo ? "DEMO " : ""}${job.job.action} · ${job.phase}${job.detail ? " · " + job.detail : ""}` }))),
    (camp.jobs || []).length ? null : h("p", { text: "No signal jobs from this browser." }),
    h("h2", { text: "Settings" }),
    h("form", { id: "ledger-settings" }, [
      h("label", {}, ["Focus minutes", h("input", { name: "focusMinutes", type: "number", min: "1", max: "180", value: String(state.settings.focusMinutes) })]),
      h("label", {}, ["Horde window days", h("input", { name: "hordeWindow", type: "number", min: "1", max: "30", value: String(camp.hordeWindow || 7) })]),
      h("button", { type: "submit", text: "Save settings" }),
    ]),
  );
  root.querySelector("#ledger-quest").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    const result = addTask(state, { title: String(data.get("title") || ""), estimatedSessions: 1, priority: "medium", dueDate: String(data.get("dueDate") || "") }, Date.now());
    if (!result.ok) return;
    const meta = { ...(camp.meta || {}), [result.task.id]: { tier: String(data.get("tier") || "guess") } };
    onChange(result.state, { ...camp, meta });
  });
  root.querySelector("#ledger-note").addEventListener("submit", (event) => {
    event.preventDefault();
    const result = addNote(state, { title: "Slab", body: String(new FormData(event.target).get("body") || "") }, Date.now());
    if (result.ok) onChange(result.state, camp);
  });
  root.querySelector("#ledger-settings").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    const result = updateSettings(state, { focusMinutes: Number(data.get("focusMinutes")) }, Date.now());
    if (!result.ok) return;
    onChange(result.state, { ...camp, hordeWindow: Number(data.get("hordeWindow")) || 7 });
  });
  root.querySelectorAll("[data-complete]").forEach((button) => button.addEventListener("click", () => {
    onChange(completeTask(state, button.dataset.complete, Date.now()), camp);
  }));
  root.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", () => {
    onChange(deleteTask(state, button.dataset.delete, Date.now()), camp);
  }));
}
