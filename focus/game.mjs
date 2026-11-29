// cf.attr.v1=Q0FWRU1BTiBGT0NVU3xLSUFSQSBMWU5OLVJPU0UuIFNNSVRI
// The camp. Walking is optional. The Ledger and the keys do the same work.

import { TILES } from "./characters.mjs";
import { drawHero, drawPerson, drawTile, drawWorld } from "./render.mjs";
import { CREW, crewPositions, lootFor, pipPosition } from "./crew.mjs";
import { starterContraption, stepContraption } from "./sandbox.mjs";
import { ALLOWED, TOKEN_KEY, WAR_HORN, buildJob, contentsBody, healthFlame, parseReceipt, receiptPhase, validateJob } from "./cf0.mjs";
import { addNote, addTask, chooseNext, dailySummary, pauseTimer, reconcile, serialize, setActiveTask, startTimer, switchMode, updateSettings } from "./core.mjs";
import { loadState, memoryStore, saveState } from "./store.mjs";
import { adjacentObject, campMap, clockPhase, dayNumber, elderSuggestion, hordeState, mapRegistry, tryMove, wallTier, PORTALS } from "./world.mjs";
import { renderLedger } from "./ledger.mjs";

const CAMP_KEY = "cf_focus_camp_v1";
const map = campMap();
const canvas = document.querySelector("#camp");
const ctx = canvas.getContext("2d");
const keys = new Set();
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

let workspace = loadState(browserStore(), Date.now()).state;
let camp = loadCamp(workspace);
let regions = [];
let health = null;
let feed = [];
let mode = "play";
let wand = "place";
let placeTile = "torch";
let wireFrom = "";
let message = "Walk with the arrows. Press E beside an object, or use the Ledger.";
let running = true;
let last = performance.now();

function browserStore() {
  try { return { available: true, read: () => localStorage.getItem("cf_focus_workspace_v1"), write: (text) => localStorage.setItem("cf_focus_workspace_v1", text) }; }
  catch { return memoryStore(); }
}

function loadCamp(state) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(CAMP_KEY) || "null"); } catch { saved = null; }
  const base = {
    foundedAt: state.updatedAt || Date.now(),
    player: { x: 80, y: 88 },
    assigned: "builder",
    xp: { builder: 0, runner: 0, scout: 0 },
    meta: {},
    jobs: [],
    props: [],
    graph: starterContraption(),
    hordeWindow: 7,
    cairns: [],
    log: [],
  };
  return saved && saved.foundedAt ? { ...base, ...saved, graph: saved.graph || base.graph } : base;
}

function persist() {
  try {
    saveState(browserStore(), workspace);
    const copy = { ...camp };
    localStorage.setItem(CAMP_KEY, JSON.stringify(copy));
  } catch { message = "This browser could not save the camp. It will last for this tab only."; }
}

function token() {
  try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
}

function say(text) {
  message = text;
  const live = document.querySelector("#status-live");
  live.textContent = "";
  setTimeout(() => { live.textContent = text; }, 20);
}

function mood() {
  const horde = hordeState(workspace.tasks, Date.now(), camp.hordeWindow);
  if (camp.log.at(-1)?.reason?.startsWith("DEMO") || camp.log.at(-1)?.reason === "health file was not read") return "error";
  if (horde.count && clockPhase(Date.now()).night) return "horde";
  if (workspace.timer.awaitingChoice) return "complete";
  if (workspace.timer.status === "running" && workspace.timer.mode !== "focus") return "break";
  if (workspace.timer.status === "running") return "focus";
  return "idle";
}

function tickTimer() {
  const result = reconcile(workspace, Date.now());
  if (!result.event) return;
  workspace = result.state;
  if (result.event.type === "completed" && result.event.mode === "focus") {
    const minutes = Math.round(result.state.sessions[0].durationMs / 60000);
    const taskId = result.state.timer.activeTaskId;
    const tier = camp.meta?.[taskId]?.tier || "guess";
    const loot = lootFor(minutes, tier);
    camp.xp[camp.assigned] = (camp.xp[camp.assigned] || 0) + loot.xp;
    camp.lastLoot = loot;
    fire("expedition-ended");
    say(`${loot.name}. ${loot.note} ${loot.xp} xp to the ${camp.assigned}.`);
  }
  if (result.event.type === "completed" && result.event.mode !== "focus") fire("break-ended");
  persist();
}

function fire(type) {
  const stepped = stepContraption(camp.graph, { type }, camp.graph.memory || {}, {
    now: Date.now(),
    token: token(),
    dryRun: camp.graph.dryRun,
  });
  camp.graph.memory = stepped.memory;
  camp.log = [...stepped.logs, ...(camp.log || [])].slice(0, 20);
  for (const action of stepped.actions) {
    if (action.type === "queue-ping") signal("ping", false);
    if (action.type === "raise-cairn") camp.cairns.push(Date.now());
    if (action.type === "notify") say(action.config.text || "The contraption spoke.");
    if (action.type === "start-focus") beginExpedition();
    if (action.type === "stop-focus") workspace = pauseTimer(workspace, Date.now()).state;
  }
}

function viewCamera(scale) {
  const viewW = canvas.width;
  const viewH = canvas.height;
  const mapW = 160 * scale;
  const mapH = 120 * scale;
  let cameraX = mapW <= viewW ? (mapW - viewW) / 2 : camp.player.x * scale - viewW / 2;
  let cameraY = mapH <= viewH ? (mapH - viewH) / 2 : camp.player.y * scale - viewH / 2;
  if (mapW > viewW) cameraX = Math.max(0, Math.min(mapW - viewW, cameraX));
  if (mapH > viewH) cameraY = Math.max(0, Math.min(mapH - viewH, cameraY));
  return { cameraX, cameraY, scale };
}

function resize() {
  const width = Math.max(320, window.innerWidth);
  const height = Math.max(320, window.innerHeight);
  const scale = Math.max(2, Math.floor(Math.min(width / 160, height / 120)));
  canvas.width = width;
  canvas.height = height;
  return scale;
}

function draw(now) {
  const scale = resize();
  const night = clockPhase(now).night || hordeState(workspace.tasks, now, camp.hordeWindow).redMoon;
  const { cameraX, cameraY } = viewCamera(scale);
  if (mode === "map") return drawMap(scale);
  drawWorld(ctx, { map, scale, cameraX, cameraY, night, grain: reduce });
  for (const prop of camp.props || []) drawTile(ctx, prop.tile, prop.x * scale - cameraX, prop.y * scale - cameraY, scale);
  const frame = mood() === "focus" && !reduce && Math.floor(now / 480) % 2 ? "walk" : "idle";
  for (const member of crewPositions({ ...camp, mood: mood() }, now)) {
    drawPerson(ctx, member.x * scale - cameraX, member.y * scale - cameraY, scale, member.mark);
  }
  const pip = pipPosition(camp.player, now);
  drawTile(ctx, "pip", pip.x * scale - cameraX, (pip.y + 8) * scale - cameraY, scale);
  drawHero(ctx, camp.player.x * scale - cameraX, camp.player.y * scale - cameraY, scale, keys.size ? frame : "idle");
  const horde = hordeState(workspace.tasks, now, camp.hordeWindow);
  for (let i = 0; i < Math.min(6, horde.count); i += 1) {
    drawTile(ctx, "enemy", (8 + i * 24) * scale - cameraX, 112 * scale - cameraY, scale);
  }
  ctx.strokeStyle = "#d4ec91";
  for (const wire of camp.graph.wires || []) {
    const from = nodePos(wire.from);
    const to = nodePos(wire.to);
    if (!from || !to) continue;
    ctx.beginPath();
    ctx.moveTo(from.x * scale - cameraX, from.y * scale - cameraY);
    ctx.lineTo(to.x * scale - cameraX, to.y * scale - cameraY);
    ctx.stroke();
  }
  paintHud(now, horde);
}

function nodePos(id) {
  const node = (camp.graph.nodes || []).find((item) => item.id === id);
  if (!node) return null;
  return camp.props.find((prop) => prop.id === id) || { x: 40 + (camp.graph.nodes.indexOf(node) * 16), y: 16 };
}

function drawMap() {
  ctx.fillStyle = "#101c19";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#f6f4eb";
  ctx.font = "16px Segoe UI, sans-serif";
  ctx.fillText(regions.length ? "Ten regions, read from registry.json" : "Registry not loaded. Nothing here is invented.", 16, 88);
  regions.forEach((region, index) => {
    const x = 16 + (index % 2) * (canvas.width / 2 - 8);
    const y = 48 + Math.floor(index / 2) * 70;
    ctx.fillStyle = "#1b2a26";
    ctx.fillRect(x, y, Math.min(360, canvas.width / 2 - 24), 62);
    ctx.fillStyle = "#d4ec91";
    ctx.fillText(region.stream, x + 8, y + 18);
    ctx.fillStyle = "#b5c7be";
    const lit = region.sites.filter((site) => site.lit).length;
    ctx.fillText(`${lit} verified, ${region.sites.length - lit} in fog`, x + 8, y + 40);
  });
}

function paintHud(now, horde) {
  const phase = clockPhase(now);
  const summary = dailySummary(workspace, now);
  document.querySelector("#day-label").textContent = `Day ${dayNumber(camp.foundedAt, now)} · ${phase.night ? "night" : "day"} · ${wallTier(summary.focusMinutes)} wall${horde.breached ? " (cosmetic breach)" : ""}`;
  const remain = workspace.timer.status === "running" ? "expedition running" : workspace.timer.status;
  document.querySelector("#clock-label").textContent = `${remain} · ${message}`;
}

function move(dt) {
  let dx = 0; let dy = 0;
  if (keys.has("arrowleft") || keys.has("a")) dx -= 1;
  if (keys.has("arrowright") || keys.has("d")) dx += 1;
  if (keys.has("arrowup") || keys.has("w")) dy -= 1;
  if (keys.has("arrowdown") || keys.has("s")) dy += 1;
  if (!dx && !dy) return;
  const step = Math.min(32, dt) * 0.04;
  const next = tryMove(map, camp.player.x, camp.player.y, dx * step, dy * step);
  camp.player.x = next.x;
  camp.player.y = next.y;
}

function use() {
  const here = adjacentObject(map, camp.player.x, camp.player.y);
  if (!here) { say("Nothing to use. Stand beside the fire, the sign, the cairn, the monolith, the rune, or the cave."); return; }
  if (here.id === "signal-fire") openSignal();
  else if (here.id === "quest-board") openJournal();
  else if (here.id === "bench") openBench();
  else if (here.id === "watchtower" || here.id === "far-cave") openHealth();
  else if (here.id === "scribe") openScribe();
  else if (here.id === "stash") openStash();
  else if (here.id === "wand") say("Bone Wand: keys 1 place, 2 move, 3 delete, 4 wire. Click the ground.");
  else if (here.id === "fire") {
    const elder = elderSuggestion(regions);
    say(elder.text);
  }
}

function panel(title, node) {
  const root = document.querySelector("#panel");
  root.hidden = false;
  root.replaceChildren(node);
  const heading = document.createElement("h2");
  heading.textContent = title;
  root.prepend(heading);
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Close";
  close.addEventListener("click", () => { root.hidden = true; mode = "play"; });
  root.append(close);
}

function openSignal() {
  const wrap = document.createElement("div");
  const demo = !token();
  wrap.append(paragraph(demo ? "DEMO. No token is saved in this browser, so lighting the fire will not commit a job and will not contact the HP." : "A token is stored only in this browser. Lighting the fire commits a ping job to command_queue/inbox."));
  const field = document.createElement("input");
  field.type = "password";
  field.autocomplete = "off";
  field.placeholder = "Fine-grained token, CF-0 contents: write";
  field.setAttribute("aria-label", "GitHub token");
  const save = button("Save token in this browser", () => {
    try { localStorage.setItem(TOKEN_KEY, field.value.trim()); field.value = ""; say("Token saved in this browser only. It is not in the camp export."); openSignal(); }
    catch { say("This browser refused to store the token."); }
  });
  const forget = button("Forget token", () => { localStorage.removeItem(TOKEN_KEY); say("Token removed from this browser."); openSignal(); });
  const light = button(demo ? "Light a DEMO fire" : "Light the Signal Fire", () => signal("ping", true));
  for (const action of ALLOWED.filter((item) => item !== "ping")) {
    wrap.append(button(`${action}${demo ? " (DEMO)" : ""}`, () => signal(action, true)));
  }
  wrap.append(field, save, forget, light);
  wrap.append(paragraph(camp.jobs.slice(0, 5).map((job) => `${job.demo ? "DEMO " : ""}${job.job.action} ${job.phase} ${job.detail || ""}`).join("\n") || "No jobs yet."));
  panel("Signal Fire", wrap);
}

function paragraph(text) {
  const node = document.createElement("p");
  node.textContent = text;
  return node;
}

function button(text, onClick) {
  const node = document.createElement("button");
  node.type = "button";
  node.textContent = text;
  node.addEventListener("click", onClick);
  return node;
}

async function signal(action, fromPlayer) {
  const id = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const job = buildJob(action, now, id);
  const problem = validateJob(job, now);
  if (problem) { say(`Job refused: ${problem}`); return; }
  const saved = token();
  if (!saved) {
    camp.jobs.unshift({ job, phase: "DEMO", demo: true, detail: "Not sent. No token, no commit, no HP receipt." });
    say(`DEMO ${action}. Nothing was written to GitHub or the HP.`);
    persist();
    if (fromPlayer) openSignal();
    return;
  }
  const body = contentsBody(job);
  try {
    const response = await fetch(`https://api.github.com/repos/whoiwts110217-creator/CF-0/contents/${body.path}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${saved}`, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
      body: JSON.stringify({ message: body.message, content: body.content, branch: body.branch }),
    });
    if (!response.ok) {
      camp.jobs.unshift({ job, phase: "failed", demo: false, detail: `GitHub answered HTTP ${response.status}. The token was not logged.` });
      say(`The ping was not committed. GitHub answered ${response.status}.`);
    } else {
      camp.jobs.unshift({ job, phase: "submitted", demo: false, detail: "Committed to inbox. Waiting for a public receipt." });
      say("Ping committed. The HP still has to poll it. A receipt is not an execution until it appears.");
      pollReceipt(job);
    }
  } catch {
    camp.jobs.unshift({ job, phase: "failed", demo: false, detail: "The browser could not reach GitHub." });
    say("Could not reach GitHub. No job was confirmed.");
  }
  persist();
  if (fromPlayer) openSignal();
}

async function pollReceipt(job) {
  const url = `https://raw.githubusercontent.com/whoiwts110217-creator/CF-0/main/command_queue/receipts/${job.id}.json`;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 15000));
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) continue;
      const receipt = parseReceipt(await response.text());
      const phase = receiptPhase(job, receipt, Math.floor(Date.now() / 1000));
      const record = camp.jobs.find((item) => item.job.id === job.id);
      if (record) { record.phase = phase; record.detail = receipt.ok ? receipt.status : receipt.error; }
      if (phase === "verified") fire("receipt-verified");
      say(`Receipt ${job.id.slice(0, 8)} is ${phase}.`);
      persist();
      return;
    } catch { /* keep waiting */ }
  }
  say("No receipt yet. Submitted is not executed.");
}

function openJournal() {
  const wrap = document.createElement("div");
  const elder = elderSuggestion(regions);
  wrap.append(paragraph(elder.text));
  wrap.append(paragraph(`Assigned crew: ${camp.assigned}.`));
  for (const member of CREW) wrap.append(button(`Assign ${member.name}`, () => { camp.assigned = member.id; say(`${member.name} will take the next expedition.`); persist(); }));
  const form = document.createElement("form");
  form.innerHTML = '<label>Quest <input name="title" required maxlength="160"></label><label>Due <input name="dueDate" type="date"></label><label>Tier <select name="tier"><option>guess</option><option>hypothesis</option><option>evidence</option><option>proof</option></select></label><button type="submit">Add quest</button>';
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const result = addTask(workspace, { title: String(data.get("title") || ""), estimatedSessions: 1, priority: "medium", dueDate: String(data.get("dueDate") || "") }, Date.now());
    if (!result.ok) { say(result.errors.title || "Quest needs a title."); return; }
    workspace = result.state;
    camp.meta[result.task.id] = { tier: String(data.get("tier") || "guess") };
    persist();
    say("Quest carved.");
    openJournal();
  });
  wrap.append(form);
  for (const task of workspace.tasks.filter((item) => item.status !== "completed").slice(0, 12)) {
    const tier = camp.meta?.[task.id]?.tier || "guess";
    wrap.append(button(`${task.title} (${tier})`, () => {
      workspace = setActiveTask(workspace, task.id, Date.now()).state;
      persist();
      say(`${task.title} is the expedition target.`);
    }));
  }
  wrap.append(paragraph("Registry quests are read-only."));
  for (const region of regions) {
    for (const site of region.sites.filter((item) => !item.lit).slice(0, 2)) {
      wrap.append(paragraph(`${site.id} ${site.title}. ${site.rubble ? "Behind rubble until " + site.unmet.join(", ") : site.status}. ${site.evidence ? "Evidence is in the registry." : "No evidence text."}`));
    }
  }
  panel("Quest journal", wrap);
}

function openBench() {
  const wrap = document.createElement("div");
  wrap.append(paragraph("The Hourglass, Horn and Moon Dial edit the same camp state as this bench. Contraptions run only while this page is open."));
  const form = document.createElement("form");
  form.innerHTML = `<label>Focus minutes <input name="focusMinutes" type="number" min="1" max="180" value="${workspace.settings.focusMinutes}"></label>
    <label>Horde window <input name="hordeWindow" type="number" min="1" max="30" value="${camp.hordeWindow}"></label>
    <label><input name="armed" type="checkbox" ${camp.graph.armed ? "checked" : ""}> Arm relay wires</label>
    <label><input name="dryRun" type="checkbox" ${camp.graph.dryRun ? "checked" : ""}> Dry run</label>
    <button type="submit">Save bench</button>`;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const next = updateSettings(workspace, { focusMinutes: Number(data.get("focusMinutes")) }, Date.now());
    if (!next.ok) { say(next.errors.focusMinutes || "Focus length was refused."); return; }
    workspace = next.state;
    camp.hordeWindow = Number(data.get("hordeWindow")) || 7;
    camp.graph.armed = data.get("armed") === "on";
    camp.graph.dryRun = data.get("dryRun") === "on";
    persist();
    say(camp.graph.armed ? "Relay wires are armed." : "Relay wires are disarmed.");
  });
  wrap.append(form);
  wrap.append(button("Export contraption", () => download("contraption.json", JSON.stringify(camp.graph, null, 2))));
  const importer = document.createElement("input");
  importer.type = "file";
  importer.accept = "application/json";
  importer.addEventListener("change", async () => {
    try {
      const graph = JSON.parse(await importer.files[0].text());
      if (!Array.isArray(graph.nodes) || !Array.isArray(graph.wires)) throw new Error("shape");
      camp.graph = { ...starterContraption(), ...graph, armed: false };
      persist();
      say("Contraption loaded and left disarmed.");
    } catch { say("That file is not a contraption."); }
  });
  wrap.append(importer);
  wrap.append(paragraph((camp.log || []).map((entry) => `${entry.id}: ${entry.reason}`).join("\n") || "No contraption log."));
  panel("Function Bench", wrap);
}

function openHealth() {
  const flame = healthFlame(health, camp.healthFetchedAt, Date.now());
  const wrap = document.createElement("div");
  wrap.append(paragraph(`Far Cave fire: ${flame.flame}. ${flame.reason}.`));
  wrap.append(paragraph("This is a read of relay/health/latest.json. It is not a live view of the HP screen."));
  if (feed.length) wrap.append(paragraph("Town crier, from updates/feed.xml: " + feed.map((item) => item).join(" | ")));
  else wrap.append(paragraph("Town crier has not read the feed yet."));
  for (const portal of PORTALS) {
    const link = document.createElement("a");
    link.href = portal.href;
    link.textContent = portal.label;
    wrap.append(document.createElement("br"), link);
  }
  panel("Watchtower", wrap);
}

function openScribe() {
  const wrap = document.createElement("div");
  wrap.append(paragraph("Carve the slab to queue open_notepad. It still needs the owner's local opt-in on the HP. This page cannot see whether Notepad opened."));
  wrap.append(paragraph(WAR_HORN.join(" ")));
  wrap.append(button(token() ? "Queue open_notepad" : "DEMO open_notepad", () => signal("open_notepad", true)));
  const form = document.createElement("form");
  form.innerHTML = '<label>Note <input name="body" required maxlength="2000"></label><button type="submit">Write note</button>';
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = addNote(workspace, { title: "Slab", body: String(new FormData(form).get("body") || "") }, Date.now());
    if (result.ok) { workspace = result.state; persist(); say("Note kept on the slab."); }
  });
  wrap.append(form);
  panel("Scribe's Slab", wrap);
}

function openStash() {
  const wrap = document.createElement("div");
  wrap.append(paragraph("Place a prop, then wire it with key 4. Props are camp objects, not relay commands, until a wire says so."));
  for (const name of ["torch", "sign", "cairn", "box", "bone", "rune"]) {
    wrap.append(button(`Place ${name}`, () => { placeTile = name; wand = "place"; say(`Bone Wand will place ${name}. Click the ground.`); document.querySelector("#panel").hidden = true; }));
  }
  panel("Stash", wrap);
}

function beginExpedition() {
  const now = Date.now();
  if (workspace.timer.awaitingChoice) workspace = chooseNext(workspace, "again", now).state;
  else if (workspace.timer.mode !== "focus" && workspace.timer.status === "idle") workspace = switchMode(workspace, "focus", now).state;
  if (workspace.timer.status !== "running") {
    const started = startTimer(workspace, now);
    if (started.ok) workspace = started.state;
  }
  persist();
  say(`Expedition. ${camp.assigned} walks out. Space pauses.`);
  document.querySelector("#timer-live").textContent = "Expedition started";
}

function capture() {
  const text = window.prompt("Scavenge a thought into the stash");
  if (!text) return;
  const result = addNote(workspace, { title: "Scavenge", body: text }, Date.now());
  if (result.ok) { workspace = result.state; persist(); say("Raw loot is in the notes. Sort it in the Ledger."); }
}

function openAsk() {
  const wrap = document.createElement("div");
  const input = document.createElement("input");
  input.setAttribute("aria-label", "Campfire ask");
  input.placeholder = "quest, focus, ping, map, ledger, bench";
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    const query = input.value.toLowerCase();
    document.querySelector("#panel").hidden = true;
    if (query.includes("quest") || query.includes("journal")) openJournal();
    else if (query.includes("focus") || query.includes("expedition")) beginExpedition();
    else if (query.includes("ping") || query.includes("signal")) openSignal();
    else if (query.includes("map") || query.includes("region")) mode = "map";
    else if (query.includes("ledger")) showLedger();
    else if (query.includes("bench")) openBench();
    else say("Try quest, focus, ping, map, ledger, or bench.");
  });
  wrap.append(input);
  panel("Campfire Ask", wrap);
  input.focus();
}

function showLedger() {
  mode = "ledger";
  document.querySelector("#ledger").hidden = false;
  renderLedger(document.querySelector("#ledger-body"), workspace, camp, (next, nextCamp) => {
    workspace = next;
    camp = nextCamp;
    persist();
    showLedger();
  });
}

function download(name, text) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

function onKey(event) {
  const typing = event.target.closest("input, textarea, select");
  if (event.key === "Escape") {
    document.querySelector("#panel").hidden = true;
    document.querySelector("#ledger").hidden = true;
    mode = "play";
    return;
  }
  if (typing) return;
  const key = event.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(key)) keys.add(key === "w" ? "arrowup" : key === "a" ? "arrowleft" : key === "s" ? "arrowdown" : key === "d" ? "arrowright" : key);
  if (key === " " ) { event.preventDefault(); if (workspace.timer.status === "running") { workspace = pauseTimer(workspace, Date.now()).state; say("Paused."); } else beginExpedition(); }
  if (key === "e") use();
  if (key === "q") openJournal();
  if (key === "c") capture();
  if (key === "b") openBench();
  if (key === "l") showLedger();
  if (key === "m") mode = mode === "map" ? "play" : "map";
  if (key === "/") { event.preventDefault(); openAsk(); }
  if (key === "1") wand = "place";
  if (key === "2") wand = "move";
  if (key === "3") wand = "delete";
  if (key === "4") { wand = "wire"; say("Wire: click two props."); }
}

function onKeyUp(event) {
  const key = event.key.toLowerCase();
  keys.delete(key);
  keys.delete(key === "w" ? "arrowup" : key === "a" ? "arrowleft" : key === "s" ? "arrowdown" : key === "d" ? "arrowright" : key);
}

canvas.addEventListener("click", (event) => {
  if (mode !== "play") { mode = "play"; return; }
  const rect = canvas.getBoundingClientRect();
  const scale = Math.max(2, Math.floor(Math.min(canvas.width / 160, canvas.height / 120)));
  const camera = viewCamera(scale);
  const worldX = ((event.clientX - rect.left) * (canvas.width / rect.width) + camera.cameraX) / scale;
  const worldY = ((event.clientY - rect.top) * (canvas.height / rect.height) + camera.cameraY) / scale;
  if (wand === "place") {
    camp.props.push({ id: "p" + camp.props.length, tile: placeTile in TILES ? placeTile : "torch", x: worldX, y: worldY });
    say(`Placed ${placeTile}.`);
    persist();
  } else if (wand === "delete") {
    camp.props = camp.props.filter((prop) => Math.hypot(prop.x - worldX, prop.y - worldY) > 12);
    persist();
  } else if (wand === "wire") {
    const hit = camp.props.find((prop) => Math.hypot(prop.x - worldX, prop.y - worldY) < 16);
    if (!hit) return;
    if (!wireFrom) wireFrom = hit.id;
    else if (wireFrom !== hit.id) {
      camp.graph.wires.push({ id: "w" + camp.graph.wires.length, from: wireFrom, to: hit.id });
      wireFrom = "";
      say("Wire tied. It does nothing until the bench arms it and a trigger matches.");
      persist();
    }
  } else {
    const next = tryMove(map, camp.player.x, camp.player.y, worldX - camp.player.x, worldY - camp.player.y);
    camp.player = { x: next.x, y: next.y };
  }
});

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); openAsk(); return; }
  onKey(event);
});
document.addEventListener("keyup", onKeyUp);
document.querySelector("#pad").addEventListener("pointerdown", (event) => {
  const move = event.target.dataset?.move;
  if (!move) return;
  const [dx, dy] = move.split(",").map(Number);
  const next = tryMove(map, camp.player.x, camp.player.y, dx * 8, dy * 8);
  camp.player = { x: next.x, y: next.y };
});
document.body.addEventListener("click", (event) => {
  const action = event.target.dataset?.action;
  if (action === "expedition") beginExpedition();
  if (action === "journal") openJournal();
  if (action === "ledger") showLedger();
  if (action === "map") mode = mode === "map" ? "play" : "map";
  if (action === "bench") openBench();
  if (action === "ask") openAsk();
  if (action === "use") use();
  if (action === "close-ledger") { document.querySelector("#ledger").hidden = true; mode = "play"; }
});

document.addEventListener("visibilitychange", () => { running = !document.hidden; if (running) last = performance.now(); });

async function loadPublic() {
  const read = async (paths) => {
    for (const path of paths) {
      try {
        const response = await fetch(path, { cache: "no-store" });
        if (response.ok) return await response.json();
      } catch { /* try the next public URL */ }
    }
    return null;
  };
  const registry = await read(["../automation_200/registry.json", "https://raw.githubusercontent.com/whoiwts110217-creator/CF-0/main/automation_200/registry.json"]);
  regions = registry ? mapRegistry(registry) : [];
  health = await read(["../relay/health/latest.json", "https://raw.githubusercontent.com/whoiwts110217-creator/CF-0/main/relay/health/latest.json"]);
  camp.healthFetchedAt = Date.now();
  try {
    const response = await fetch("../updates/feed.xml");
    if (response.ok) {
      const xml = new DOMParser().parseFromString(await response.text(), "text/xml");
      feed = [...xml.querySelectorAll("item title")].slice(0, 3).map((node) => node.textContent);
    }
  } catch { feed = []; }
  if (!registry) say("Registry was not read. The regions map will not invent tasks.");
}

function frame(now) {
  if (running && mode === "play") {
    move(now - last);
    draw(now);
  } else if (mode === "map") draw(now);
  last = now;
  requestAnimationFrame(frame);
}

function exportAll() {
  download("caveman-focus-camp.json", JSON.stringify({ workspace: JSON.parse(serialize(workspace)), camp }, null, 2));
  say("Export saved. The GitHub token is not in the file.");
}

document.addEventListener("keydown", (event) => {
  if (event.key === "F2") exportAll();
});

loadPublic();
setInterval(tickTimer, 250);
requestAnimationFrame(frame);
