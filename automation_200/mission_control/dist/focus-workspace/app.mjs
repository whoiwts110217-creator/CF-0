import { floorPercent, STATIONS } from "./layout.mjs";
import { createLlm } from "./llm.mjs";
import { createOffice } from "./sim.mjs";
import { createIdbDriver, createMemoryDriver, exportPayload, loadDocument, readSettings, saveDocument, writeSettings } from "./storage.mjs";
import { elapsedMs } from "./timer.mjs";
import { createVoice, speak } from "./voice.mjs";

const $ = id => document.getElementById(id);
const canvas = $("office-canvas");
const floor = $("floor-2d");
const floorMap = $("floor-map");
const statusEl = $("office-status");
const banner = $("fallback-banner");
const llm = createLlm();
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

let office = null;
let world = null;
let settings = null;
let settingsPreserve = false;
let driver = null;
let saveTimer = 0;
let scrubbing = false;
let toastId = null;
let toastTimer = 0;
let selectedId = null;
let highlight = null;
let shotRect = null;
let feedbackSpot = { name: "feedback", x: -4.55, y: 1, z: 4.65 };
let loopOn = false;
let lastClock = "";
let lastInbox = "";
let lastAgents = "";
let lastLog = "";

const voice = createVoice({
  Recognition: window.SpeechRecognition || window.webkitSpeechRecognition,
  onFinal: text => {
    $("command-input").value = text;
    submit(text);
  },
  onStatus: text => { if (text) setStatus(text); },
});

init().catch(error => setStatus(error.message || "The office failed to start."));

async function init() {
  const [room, libraryDoc, utteranceDoc, skillDoc] = await Promise.all([
    fetch("./data/room-001.json").then(readJson),
    fetch("./data/task-library.json").then(readJson),
    fetch("./data/utterances.json").then(readJson),
    fetch("./data/skills.json").then(readJson),
  ]);
  const loaded = readSettings(localStorage);
  settings = loaded.settings;
  settingsPreserve = loaded.preserve === true;
  if (loaded.warning) setStatus(loaded.warning);
  driver = await openDriver();
  let doc = null;
  try {
    doc = await loadDocument(driver);
  } catch {
    doc = null;
    setStatus("Saved records could not be read. Starting from an empty office on this tab.");
  }
  const hasHistory = doc && (doc.items?.length || doc.log?.length);
  office = createOffice({
    agents: room.agents,
    library: libraryDoc.tasks,
    utterances: utteranceDoc.utterances,
    skills: skillDoc.skills,
    doc: hasHistory ? doc : null,
    now: Date.now(),
    seed: settings.preferences.seed,
    speed: settings.preferences.speed,
    motionMs: reducedMotion || settings.preferences.calmMode ? 0 : 5700,
  });
  office.setSpeed(settings.preferences.speed);
  bind();
  applySettingsToForm();
  paint(true);
  setStatus(hasHistory ? "Office restored from this browser." : "Office is running. The morning's finished work is already in the inbox.");
  await mountWorld();
  startLoop();
}

async function readJson(response) {
  if (!response.ok) throw new Error(`Could not load ${response.url}.`);
  return response.json();
}

async function openDriver() {
  if (!window.indexedDB) {
    setStatus("IndexedDB is missing. This tab will keep records only until you close it.");
    return createMemoryDriver();
  }
  try {
    const idb = createIdbDriver();
    await idb.keys("document");
    return idb;
  } catch {
    setStatus("IndexedDB did not open. Records stay in memory for this tab only.");
    return createMemoryDriver();
  }
}

function bind() {
  $("speed-1").onclick = () => setSpeed(1);
  $("speed-10").onclick = () => setSpeed(10);
  $("speed-60").onclick = () => setSpeed(60);
  $("sync-now").onclick = () => { office.syncNow(Date.now()); paint(true); persist(); };
  $("time-scrub").addEventListener("pointerdown", () => { scrubbing = true; });
  $("time-scrub").addEventListener("change", event => {
    office.scrubToMinute(Number(event.target.value));
    scrubbing = false;
    paint(true);
    persist();
  });
  $("time-scrub").addEventListener("input", event => {
    office.scrubToMinute(Number(event.target.value));
    paint(false);
  });
  $("replay-day").onclick = () => {
    const seed = clampSeed($("seed-input").value);
    if (!confirm("Replay today with this seed? Schedule cards for today are replaced. Voice cards stay.")) return;
    office.replayToday(seed);
    settings.preferences.seed = seed;
    saveSettings();
    paint(true);
    persist();
  };
  $("seed-input").addEventListener("change", () => {
    settings.preferences.seed = clampSeed($("seed-input").value);
    saveSettings();
  });
  $("command-bar").addEventListener("submit", event => {
    event.preventDefault();
    submit($("command-input").value);
  });
  document.querySelectorAll("[data-command]").forEach(button => {
    button.addEventListener("click", () => submit(button.dataset.command));
  });
  $("talk-btn").addEventListener("pointerdown", event => {
    event.preventDefault();
    $("talk-btn").setAttribute("aria-pressed", "true");
    voice.start();
  });
  $("talk-btn").addEventListener("pointerup", () => stopTalk());
  $("talk-btn").addEventListener("pointercancel", () => stopTalk());
  $("talk-btn").addEventListener("keydown", event => {
    if (event.key === " " || event.key === "Enter") { event.preventDefault(); voice.start(); }
  });
  $("talk-btn").addEventListener("keyup", event => {
    if (event.key === " " || event.key === "Enter") voice.stop();
  });
  $("feedback-open").onclick = () => openFeedback(feedbackSpot);
  const feedbackVoice = createVoice({
    Recognition: window.SpeechRecognition || window.webkitSpeechRecognition,
    onFinal: text => { $("feedback-text").value = ($("feedback-text").value + " " + text).trim(); },
    onStatus: text => { if (text) $("feedback-capture").textContent = text; },
  });
  $("feedback-talk").addEventListener("pointerdown", event => { event.preventDefault(); feedbackVoice.start(); });
  $("feedback-talk").addEventListener("pointerup", () => feedbackVoice.stop());
  $("feedback-close").onclick = () => $("feedback-dialog").close();
  $("feedback-form").addEventListener("submit", event => {
    event.preventDefault();
    saveFeedback();
  });
  bindShotBox();
  $("show-routine").onchange = () => {
    settings.preferences.showRoutine = $("show-routine").checked;
    saveSettings();
    paint(true);
  };
  $("calm-mode").onchange = async () => {
    settings.preferences.calmMode = $("calm-mode").checked;
    saveSettings();
    await mountWorld();
  };
  $("view-2d").onchange = async () => {
    settings.preferences.force2d = $("view-2d").checked;
    saveSettings();
    await mountWorld();
  };
  $("speech-replies").onchange = () => {
    settings.preferences.speechReplies = $("speech-replies").checked;
    saveSettings();
  };
  $("quality").onchange = async () => {
    settings.preferences.quality = $("quality").value;
    saveSettings();
    await mountWorld();
  };
  $("export-doc").onclick = () => {
    const blob = new Blob([JSON.stringify(exportPayload(office.document()), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "cf0-focus-workspace.json";
    link.click();
    URL.revokeObjectURL(url);
  };
  $("import-doc").onchange = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || parsed.schema !== "cf0.focus_workspace.v1" || !Array.isArray(parsed.items)) {
        setStatus("Import rejected. The file is not a focus workspace document. Current records were kept.");
        return;
      }
      if (!confirm(`Replace this browser's office with ${parsed.items.length} cards?`)) return;
      await saveDocument(driver, parsed);
      location.reload();
    } catch {
      setStatus("Import could not be read. Current records were kept.");
    }
  };
  $("quote-form").addEventListener("submit", event => {
    event.preventDefault();
    const quote = [...office.document().items].reverse().find(item => item.kind === "quote" && item.status === "active");
    if (!quote) {
      $("quote-result").textContent = "No quote shell yet. Ask for an empty quote first.";
      return;
    }
    const data = new FormData(event.target);
    const inputs = {};
    for (const key of ["pieceLength", "usableLength", "piecesNeeded", "pricePerStock", "laborHours", "shopRate", "markupPct", "marginPct"]) {
      const raw = data.get(key);
      inputs[key] = raw === "" ? null : Number(raw);
    }
    const updated = office.updateQuote(quote.id, inputs);
    $("quote-result").textContent = updated?.body || "Quote updated.";
    paint(true);
    persist();
  });
  $("bill-form").addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(event.target);
    office.addBill({
      label: data.get("label"),
      amount: data.get("amount"),
      due: data.get("due"),
      expectedCheck: data.get("expectedCheck"),
    }, Date.now());
    event.target.reset();
    paint(true);
    persist();
  });
  $("llm-send").onclick = async () => {
    llm.setEndpoint($("llm-endpoint").value);
    const line = $("command-input").value.trim();
    if (!line) { setStatus("Type a command before sending it to an endpoint."); return; }
    if (!confirm("Send only this command line to the endpoint? Cards and screenshots stay on this device.")) return;
    const result = await llm.complete(line);
    setStatus(result.ok ? result.text : result.reason);
  };
  $("toast-undo").onclick = () => {
    if (!toastId) return;
    const result = office.undo(toastId);
    hideToast();
    if (result.ok) setStatus(`Restored “${result.item.title}”.`);
    paint(true);
    persist();
  };
  $("walk-toggle").onclick = () => {
    const on = document.body.dataset.walk !== "true";
    document.body.dataset.walk = on ? "true" : "false";
    $("walk-toggle").setAttribute("aria-pressed", String(on));
    world?.setWalk(on);
    setStatus(on ? "Walk mode. WASD moves, mouse looks, Esc releases the pointer." : "Orbit mode. Drag to look around.");
  };
  for (const zone of [$("trash-zone"), $("copier-zone")]) {
    zone.addEventListener("dragover", event => { event.preventDefault(); zone.classList.add("hot"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("hot"));
    zone.addEventListener("drop", event => {
      event.preventDefault();
      zone.classList.remove("hot");
      const id = event.dataTransfer.getData("text/plain");
      if (zone.id === "trash-zone") voidTrash(id);
      else voidCopy(id);
    });
    zone.addEventListener("keydown", event => {
      if (event.key !== "Enter" || !selectedId) return;
      if (zone.id === "trash-zone") voidTrash(selectedId);
      else voidCopy(selectedId);
    });
  }
  canvas.addEventListener("dragover", event => {
    event.preventDefault();
    if (!world) return;
    const hit = world.stationAt(event.clientX, event.clientY);
    highlight = typeof hit === "string" ? hit : null;
    world.highlight(highlight);
  });
  canvas.addEventListener("drop", event => {
    event.preventDefault();
    const id = event.dataTransfer.getData("text/plain");
    const hit = world?.stationAt(event.clientX, event.clientY);
    if (hit === "trash") voidTrash(id);
    else if (hit === "copier") voidCopy(id);
    world?.highlight(null);
  });
  canvas.addEventListener("click", event => {
    if (!world) return;
    const hit = world.stationAt(event.clientX, event.clientY);
    if (hit === "feedback") openFeedback(feedbackSpot);
    else if (hit?.agentId) selectAgent(hit.agentId);
  });
  canvas.addEventListener("pointerdown", () => {
    if ($("view-2d").checked) return;
    if (document.body.dataset.walk === "true") canvas.requestPointerLock?.();
  });
  document.addEventListener("mousemove", event => {
    if (document.pointerLockElement === canvas) world?.look(event.movementX, event.movementY);
  });
  document.addEventListener("keydown", event => {
    world?.key(event, true);
    if (event.key === "Escape") {
      document.exitPointerLock?.();
      $("feedback-dialog").close();
      $("confirm-dialog").close();
    }
    if (event.key === "e" || event.key === "E") {
      const near = world?.nearest();
      if (!near || event.target.matches("input, textarea")) return;
      if (near.name === "trash" && selectedId) voidTrash(selectedId);
      else if (near.name === "copier" && selectedId) voidCopy(selectedId);
      else if (near.name === "feedback") openFeedback(feedbackSpot);
      else setStatus(`${near.label}.`);
    }
    if (event.key === "Delete" && selectedId && !event.target.matches("input, textarea")) voidTrash(selectedId);
    if ((event.key === "v" || event.key === "V") && event.shiftKey && !event.target.matches("input, textarea")) {
      document.body.dataset.walk = document.body.dataset.walk === "true" ? "false" : "true";
      world?.setWalk(document.body.dataset.walk === "true");
      setStatus(document.body.dataset.walk === "true" ? "Walk mode. WASD moves, mouse looks, Esc releases." : "Orbit mode.");
    }
  });
  document.addEventListener("keyup", event => world?.key(event, false));
  window.addEventListener("resize", () => world?.resize());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else { office.tick(Date.now()); paint(true); persist(); startLoop(); }
  });
  window.addEventListener("storage", event => {
    if (event.key === "cf0.focus-workspace.v1") setStatus("Settings changed in another tab. Reload to use them.");
  });
}

function stopTalk() {
  $("talk-btn").setAttribute("aria-pressed", "false");
  voice.stop();
}

function submit(text) {
  const result = office.command(text, Date.now());
  $("command-input").value = "";
  if (result.action === "trash.drop" && result.ok && !result.pending) {
    const trashed = [...office.document().items].reverse().find(item => item.status === "trashed");
    if (trashed) showToast(`Moved “${trashed.title}” to the trash.`, trashed.id);
  }
  if (!result.pending) speak(result.message, settings.preferences.speechReplies);
  paint(true);
  persist();
  setStatus(result.message || "Nothing changed.");
}

function setSpeed(speed) {
  office.setSpeed(speed);
  settings.preferences.speed = speed;
  saveSettings();
  for (const [id, value] of [["speed-1", 1], ["speed-10", 10], ["speed-60", 60]]) {
    $(id).setAttribute("aria-pressed", String(value === speed));
  }
}

async function mountWorld() {
  world?.dispose();
  world = null;
  const force2d = settings.preferences.force2d || !webglOk();
  if (force2d) {
    canvas.hidden = true;
    floor.hidden = false;
    banner.hidden = false;
    banner.textContent = webglOk()
      ? "2D floor is on. The same crew, clock, and cards are in the panel."
      : "WebGL is unavailable. The 2D floor and the panels still run the office.";
    paint(true);
    return;
  }
  try {
    const mod = await import("./world.mjs");
    world = await mod.mountOffice(canvas, {
      quality: settings.preferences.quality,
      reducedMotion: reducedMotion || settings.preferences.calmMode,
    });
    canvas.hidden = false;
    floor.hidden = true;
    banner.hidden = true;
    paint(true);
  } catch (error) {
    canvas.hidden = true;
    floor.hidden = false;
    banner.hidden = false;
    banner.textContent = `3D view failed (${error.message || "WebGL"}). The 2D floor is showing the same office.`;
  }
}

function startLoop() {
  if (loopOn) return;
  loopOn = true;
  const step = () => {
    if (!loopOn) return;
    const events = office.tick(Date.now());
    const arrived = events.some(event => event?.origin === "voice" && event.id === "job");
    if (arrived) {
      const last = [...office.document().log].reverse().find(line => line.origin === "voice");
      if (last) {
        setStatus(last.text);
        speak(last.text, settings.preferences.speechReplies);
      }
    }
    if (events.length || Date.now() % 5000 < 32) persist();
    paint(false);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function stopLoop() { loopOn = false; }

function paint(force) {
  const snap = office.view();
  if (snap.clock !== lastClock || force) {
    lastClock = snap.clock;
    $("clock-readout").textContent = snap.clock;
    $("phase-label").textContent = `${snap.phase} · office day ${snap.dayKey} · seed ${snap.seed}`;
    if (!scrubbing) $("time-scrub").value = String(Math.floor(snap.minute));
    world?.setClock(snap.clock);
  }
  world?.setLighting(snap.lighting, settings.preferences.calmMode);
  world?.setAgents(snap.agents);
  const agentSig = snap.agents.map(agent => `${agent.id}:${agent.status}:${agent.task}:${agent.lifecycle}`).join("|");
  if (agentSig !== lastAgents || force) {
    lastAgents = agentSig;
    paintAgents(snap.agents);
    paintFloor(snap.agents);
  }
  const items = visibleItems();
  const inboxSig = items.map(item => `${item.id}:${item.status}`).join("|") + settings.preferences.showRoutine;
  if (inboxSig !== lastInbox || force) {
    lastInbox = inboxSig;
    paintInbox(items);
  }
  const log = office.document().log;
  const logSig = log.length ? log[log.length - 1].id : "0";
  if (logSig !== lastLog || force) {
    lastLog = logSig;
    paintLog(log);
  }
  const summary = [...office.document().items].reverse().find(item => item.kind === "summary");
  $("daily-summary").textContent = summary ? `${summary.title}\n${summary.body}` : "No daily summary yet. One is filed at midnight.";
  const session = office.document().session;
  $("focus-readout").textContent = session
    ? `Focus ${session.status}. ${Math.round(elapsedMs(session, Date.now()) / 1000)}s of ${Math.round(session.plannedMs / 1000)}s. Honest time ignores pauses.`
    : `Honest focus blocks counted: ${office.document().honestCompletions || 0}.`;
  const near = world?.nearest();
  $("interact-prompt").hidden = !near;
  if (near) $("interact-prompt").textContent = `E · ${near.label}`;
}

function visibleItems() {
  return office.document().items.filter(item => {
    if (item.status === "trashed") return false;
    if (!settings.preferences.showRoutine && item.kind === "routine") return false;
    return true;
  }).slice(-40).reverse();
}

function paintAgents(agents) {
  const list = $("agent-list");
  list.replaceChildren();
  for (const agent of agents) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "agent";
    button.innerHTML = `<strong>${agent.name}</strong> <span class="meta">${agent.shift} · ${agent.status} · ${agent.lifecycle}</span><span class="meta">${agent.task}</span>`;
    button.onclick = () => selectAgent(agent.id);
    const controls = document.createElement("div");
    controls.className = "row";
    for (const [label, state] of [["Start", "running"], ["Pause", "paused"], ["Stop", "stopped"], ["Reset", "reset"]]) {
      const control = document.createElement("button");
      control.type = "button";
      control.textContent = label;
      control.onclick = () => {
        if (state === "reset") {
          if (!confirm(`Reset ${agent.name}? Only that memory is cleared.`)) return;
          office.resetAgent(agent.id);
        } else office.setLifecycle(agent.id, state);
        paint(true);
        persist();
      };
      controls.append(control);
    }
    li.append(button, controls);
    list.append(li);
  }
}

function paintInbox(items) {
  const list = $("inbox-list");
  list.replaceChildren();
  if (!items.length) {
    const li = document.createElement("li");
    li.textContent = "No cards yet.";
    list.append(li);
    return;
  }
  for (const item of items) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "card";
    button.dataset.id = item.id;
    button.draggable = true;
    button.setAttribute("aria-pressed", String(item.id === selectedId));
    button.innerHTML = `<strong>${item.title}</strong><span class="meta">${item.kind} · ${item.agentName || "Office"} · ${item.dayKey}</span>`;
    button.onclick = () => {
      selectedId = item.id;
      office.select(item.id);
      paint(true);
    };
    button.addEventListener("dragstart", event => {
      event.dataTransfer.setData("text/plain", item.id);
      event.dataTransfer.effectAllowed = "copyMove";
      selectedId = item.id;
      office.select(item.id);
    });
    li.append(button);
    list.append(li);
  }
}

function paintLog(log) {
  const list = $("activity-log");
  list.replaceChildren();
  for (const line of log.slice(-12).reverse()) {
    const li = document.createElement("li");
    li.textContent = `${line.agentName}: ${line.text}`;
    list.append(li);
  }
}

function paintFloor(agents) {
  floorMap.replaceChildren();
  for (const [name, pos] of Object.entries(STATIONS)) {
    const pin = document.createElement("div");
    pin.className = "station-pin";
    const spot = floorPercent(pos.x, pos.z);
    pin.style.left = `${spot.left}%`;
    pin.style.top = `${spot.top}%`;
    pin.textContent = pos.label;
    floorMap.append(pin);
  }
  for (const agent of agents) {
    const dot = document.createElement("div");
    dot.className = "dot";
    dot.dataset.on = String(agent.onDuty || agent.status === "Interrupted");
    const pos = stationPoint(agent);
    const spot = floorPercent(pos.x, pos.z);
    dot.style.left = `${spot.left}%`;
    dot.style.top = `${spot.top}%`;
    dot.textContent = `${agent.name.split(" ").slice(-1)} · ${agent.status}`;
    floorMap.append(dot);
  }
}

function stationPoint(agent) {
  if (agent.station === "desk") {
    const col = agent.index % 5;
    const row = agent.index < 5 ? 0 : 1;
    return { x: -6 + col * 3, z: (row === 0 ? -2.2 : 1.25) + 0.78 };
  }
  return STATIONS[agent.station] || STATIONS.entrance;
}

function voidTrash(id) {
  const result = office.trash(id, Date.now(), false);
  if (result.needsConfirm) {
    $("confirm-text").textContent = result.error;
    $("confirm-dialog").showModal();
    $("confirm-yes").onclick = () => {
      office.trash(id, Date.now(), true);
      $("confirm-dialog").close();
      showToast("Deleted after confirmation.", id);
      paint(true);
      persist();
    };
    $("confirm-no").onclick = () => $("confirm-dialog").close();
    return;
  }
  if (!result.ok) { setStatus(result.error); return; }
  showToast(`Moved “${result.item.title}” to the trash.`, result.item.id);
  selectedId = null;
  paint(true);
  persist();
}

function voidCopy(id) {
  const result = office.copy(id, Date.now());
  setStatus(result.ok ? `Copied to “${result.item.title}”.` : result.error);
  paint(true);
  persist();
}

function showToast(text, id) {
  toastId = id;
  $("toast-text").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 10000);
}

function hideToast() {
  $("toast").hidden = true;
  toastId = null;
}

function openFeedback(spot) {
  feedbackSpot = spot;
  $("feedback-spot").textContent = `Tied to ${spot.name}.`;
  shotRect = null;
  $("shot-box").hidden = true;
  const img = $("shot");
  if (world) {
    try {
      img.src = world.screenshot();
      $("feedback-capture").textContent = "Drag a rectangle on the picture, then write or speak.";
    } catch {
      img.removeAttribute("src");
      $("feedback-capture").textContent = "The canvas screenshot was blocked. You can still save the note.";
    }
  } else {
    img.removeAttribute("src");
    $("feedback-capture").textContent = "2D view has no canvas screenshot. The note is still saved.";
  }
  $("feedback-text").value = "";
  $("feedback-dialog").showModal();
}

function bindShotBox() {
  const wrap = $("shot-wrap");
  let start = null;
  wrap.addEventListener("pointerdown", event => {
    const rect = wrap.getBoundingClientRect();
    start = { x: event.clientX - rect.left, y: event.clientY - rect.top, rect };
    $("shot-box").hidden = false;
  });
  wrap.addEventListener("pointermove", event => {
    if (!start) return;
    const x = event.clientX - start.rect.left;
    const y = event.clientY - start.rect.top;
    const box = $("shot-box");
    const left = Math.min(start.x, x);
    const top = Math.min(start.y, y);
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${Math.abs(x - start.x)}px`;
    box.style.height = `${Math.abs(y - start.y)}px`;
  });
  wrap.addEventListener("pointerup", () => {
    if (!start) return;
    const box = $("shot-box");
    const rect = wrap.getBoundingClientRect();
    shotRect = {
      x: parseFloat(box.style.left) / rect.width,
      y: parseFloat(box.style.top) / rect.height,
      w: parseFloat(box.style.width) / rect.width,
      h: parseFloat(box.style.height) / rect.height,
    };
    start = null;
  });
}

function saveFeedback() {
  const text = $("feedback-text").value.trim();
  if (!text) { setStatus("Write or speak the note before saving."); return; }
  const img = $("shot");
  office.addThread({
    id: `thread-${Date.now().toString(36)}`,
    spot: feedbackSpot,
    highlight: shotRect,
    image: img.src || null,
    captureNote: $("feedback-capture").textContent,
    revisions: [{ at: new Date().toISOString(), text, source: "typed" }],
    status: "open",
    createdAt: new Date().toISOString(),
  });
  $("feedback-dialog").close();
  setStatus("Feedback note saved on this device, tied to that spot.");
  persist();
}

function selectAgent(id) {
  const agent = office.view().agents.find(item => item.id === id);
  if (agent) setStatus(`${agent.name} is ${agent.status.toLowerCase()}: ${agent.task}`);
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await saveDocument(driver, office.document());
    } catch {
      setStatus("Records could not be saved. They are still in this tab.");
    }
  }, 250);
}

function saveSettings() {
  if (settingsPreserve) return;
  settings.updatedAt = new Date().toISOString();
  const result = writeSettings(localStorage, settings);
  if (!result.ok) setStatus(result.error);
}

function applySettingsToForm() {
  $("seed-input").value = String(settings.preferences.seed);
  $("show-routine").checked = settings.preferences.showRoutine;
  $("calm-mode").checked = settings.preferences.calmMode;
  $("view-2d").checked = settings.preferences.force2d;
  $("speech-replies").checked = settings.preferences.speechReplies;
  $("quality").value = settings.preferences.quality;
  setSpeed(settings.preferences.speed);
}

function setStatus(text) { statusEl.textContent = text; }

function clampSeed(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 999999) return 1;
  return n;
}

function webglOk() {
  try {
    const probe = document.createElement("canvas");
    return Boolean(window.WebGLRenderingContext && (probe.getContext("webgl2") || probe.getContext("webgl")));
  } catch {
    return false;
  }
}
