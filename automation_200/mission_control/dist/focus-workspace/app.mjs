import { floorPercent, placedStation, STATIONS } from "./layout.mjs";
import { createLlm } from "./llm.mjs";
import { createOffice } from "./sim.mjs";
import { createIdbDriver, createMemoryDriver, exportPayload, loadDocument, readSettings, saveDocument, writeSettings } from "./storage.mjs";
import { upcomingAgenda } from "./schedule.mjs";
import { appendRecipeStep, elapsedMs, progressFromHonest, streakFromHistory } from "./timer.mjs";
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
let lastAgenda = "";
let heldProp = null;
const propUndo = [];
const FLOOR = ["Invoice", "Quotes", "Payables", "Board", "Meetings", "Records", "Break", "Bridge"];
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
let building = { rooms: [], room_pitch: 12 };
const adopted = new Set(["room-001"]);
let fpsFrames = 0;
let fpsAt = 0;
let activeThread = null;
let editorSig = "";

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
  const [room, libraryDoc, utteranceDoc, skillDoc, buildingDoc] = await Promise.all([
    fetch("./data/room-001.json").then(readJson),
    fetch("./data/task-library.json").then(readJson),
    fetch("./data/utterances.json").then(readJson),
    fetch("./data/skills.json").then(readJson),
    fetch("./data/building.json").then(readJson),
  ]);
  building = buildingDoc;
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
  office.setAutoContinue(settings.preferences.autoContinue);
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
  $("feedback-reply").onclick = () => pushFeedback(false);
  $("feedback-accept").onclick = () => pushFeedback(true);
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
  $("start-break").onclick = () => beginBreak(5);
  $("start-long-break").onclick = () => beginBreak(15);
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
  $("tool-toggle").onclick = () => {
    const on = document.body.dataset.tool !== "true";
    document.body.dataset.tool = on ? "true" : "false";
    document.body.dataset.move = on ? "true" : "false";
    $("tool-toggle").setAttribute("aria-pressed", String(on));
    $("move-toggle").setAttribute("aria-pressed", String(on));
    $("tool-panel").hidden = !on;
    world?.setTool(on);
    world?.setMove(on);
    world?.setWalk(false);
    document.body.dataset.walk = "false";
    setStatus(on ? "Tool gun. Spawn a prop, then drag it. R rotates. Link moves two props together." : "Orbit mode.");
  };
  for (const button of document.querySelectorAll("[data-spawn]")) {
    button.onclick = () => spawnProp(button.dataset.spawn);
  }
  $("prop-duplicate").onclick = () => duplicateProp();
  $("prop-link").onclick = () => linkProp();
  $("prop-delete").onclick = () => deleteProp();
  $("prop-undo").onclick = () => undoProp();
  $("save-recipe").onclick = () => saveRecipe();
  $("run-recipe").onclick = () => runRecipe();
  $("day-tour").onclick = () => startDayTour();
  $("move-toggle").onclick = () => {
    const on = document.body.dataset.move !== "true";
    document.body.dataset.move = on ? "true" : "false";
    document.body.dataset.walk = "false";
    $("move-toggle").setAttribute("aria-pressed", String(on));
    $("walk-toggle").setAttribute("aria-pressed", "false");
    world?.setWalk(false);
    world?.setMove(on);
    setStatus(on ? "Move mode. Drag furniture to slide it. R rotates the piece you are holding." : "Orbit mode.");
  };
  $("fps-toggle").onclick = () => {
    settings.preferences.showFps = !settings.preferences.showFps;
    $("fps-toggle").setAttribute("aria-pressed", String(settings.preferences.showFps));
    $("perf-readout").hidden = !settings.preferences.showFps;
    saveSettings();
  };
  $("auto-continue").onchange = () => {
    settings.preferences.autoContinue = $("auto-continue").checked;
    office.setAutoContinue(settings.preferences.autoContinue);
    saveSettings();
  };
  const ambience = new Audio("./assets/audio/office-hum.wav");
  ambience.loop = true;
  ambience.volume = 0.35;
  $("ambient").onchange = () => {
    settings.preferences.ambient = $("ambient").checked;
    saveSettings();
    if (settings.preferences.ambient) {
      ambience.play().catch(() => setStatus("The browser blocked the office hum."));
    } else ambience.pause();
  };
  $("walk-toggle").onclick = () => {
    const on = document.body.dataset.walk !== "true";
    document.body.dataset.walk = on ? "true" : "false";
    document.body.dataset.move = "false";
    $("walk-toggle").setAttribute("aria-pressed", String(on));
    $("move-toggle").setAttribute("aria-pressed", "false");
    world?.setMove(false);
    world?.setWalk(on);
    setStatus(on ? "Walk mode. WASD moves, mouse looks, Esc releases the pointer." : "Orbit mode. Drag to look around.");
  };
  for (const zone of [$("trash-zone"), $("copier-zone"), $("file-zone")]) {
    zone.addEventListener("dragover", event => { event.preventDefault(); zone.classList.add("hot"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("hot"));
    zone.addEventListener("drop", event => {
      event.preventDefault();
      zone.classList.remove("hot");
      const id = event.dataTransfer.getData("text/plain");
      if (zone.id === "trash-zone") voidTrash(id);
      else if (zone.id === "file-zone") voidFile(id, "Master Records", "file-zone");
      else voidCopy(id);
    });
    zone.addEventListener("keydown", event => {
      if (event.key !== "Enter" || !selectedId) return;
      if (zone.id === "trash-zone") voidTrash(selectedId);
      else if (zone.id === "file-zone") voidFile(selectedId, "Master Records", "file-zone");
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
    else if (hit === "filing" || hit === "desk") voidFile(id, hit === "filing" ? "Master Records" : "Working Documents", hit);
    world?.highlight(null);
  });
  canvas.addEventListener("click", event => {
    if (!world) return;
    const hit = world.stationAt(event.clientX, event.clientY);
    if (hit === "feedback") openFeedback(feedbackSpot);
    else if (hit === "filing") {
      world?.openDrawers();
      setStatus(cabinetStatus());
    }
    else if (hit?.door != null) {
      const room = building.rooms[hit.door];
      if (room) chooseRoom(room);
    } else if (hit?.agentId) selectAgent(hit.agentId);
  });
  canvas.addEventListener("pointerdown", event => {
    if ($("view-2d").checked) return;
    if (document.body.dataset.move === "true" && world?.grabPointer(event, "down")) return;
    if (document.body.dataset.walk === "true") canvas.requestPointerLock?.();
  });
  canvas.addEventListener("pointermove", event => {
    if (document.body.dataset.move === "true") world?.grabPointer(event, "move");
  });
  window.addEventListener("pointerup", event => {
    if (document.body.dataset.move !== "true") return;
    const pose = world?.grabPointer(event, "up");
    if (pose?.id) {
      if (String(pose.id).startsWith("prop-")) {
        const prop = office.document().props.find(item => item.id === pose.id);
        if (prop) {
          prop.x = pose.x;
          prop.z = pose.z;
          prop.rot = pose.rot;
          heldProp = prop.id;
          persist();
        }
      } else {
        settings.preferences.furniture[pose.id] = { x: pose.x, z: pose.z, rot: pose.rot };
        saveSettings();
      }
      setStatus(`Placed ${pose.id}.`);
    }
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
      else if (near.name === "filing" && selectedId) voidFile(selectedId, "Master Records", "filing");
      else if (near.name === "filing") setStatus(cabinetStatus());
      else if (near.name === "feedback") openFeedback(feedbackSpot);
      else setStatus(`${near.label}.`);
    }
    if (event.key === "Delete" && selectedId && !event.target.matches("input, textarea")) voidTrash(selectedId);
    if ((event.key === "r" || event.key === "R") && document.body.dataset.move === "true" && !event.target.matches("input, textarea")) {
      const pose = world?.rotateGrabbed();
      if (pose?.id) {
        settings.preferences.furniture[pose.id] = { x: pose.x, z: pose.z, rot: pose.rot };
        saveSettings();
      }
    }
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
      layout: settings.preferences.furniture,
    });
    canvas.hidden = false;
    floor.hidden = true;
    banner.hidden = true;
    world.setEnter(slot => {
      const next = building.rooms[slot];
      if (next && next.id !== office.view().activeRoom) chooseRoom(next, true);
    });
    world.loadProps(office.document().props);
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
    fpsFrames += 1;
    const stamp = performance.now();
    if (stamp - fpsAt >= 1000) {
      document.body.dataset.fps = String(fpsFrames);
      document.body.dataset.heap = performance.memory ? String(Math.round(performance.memory.usedJSHeapSize / 1048576)) : "";
      document.body.dataset.agents = String(office.loadedAgents());
      fpsFrames = 0;
      fpsAt = stamp;
      if (settings.preferences.showFps) {
        const report = world?.report?.() || {};
        $("perf-readout").textContent = `${document.body.dataset.fps || "0"} FPS\n${report.quality || settings.preferences.quality} · SSAO ${report.ssao || "off"}\n${report.cast || "capsule"} · ${document.body.dataset.agents || "0"} agents${document.body.dataset.heap ? ` · ${document.body.dataset.heap} MB` : ""}`;
      }
    }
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
  const crew = snap.agents.filter(agent => agent.roomId === snap.activeRoom);
  world?.setAgents(crew, snap.activeRoom);
  const agenda = agendaFor(Math.floor(snap.minute / 60));
  if (agenda !== lastAgenda) {
    lastAgenda = agenda;
    world?.setAgenda(agenda);
  }
  paintMinimap(snap.activeRoom);
  const duty = crew.filter(agent => agent.onDuty);
  const planner = $("planner");
  if (planner) {
    const lines = upcomingAgenda(office.plan(), duty, snap.minute, 120);
    planner.textContent = lines.length
      ? lines.join("\n")
      : "Nobody from this room is on shift in the next two hours.";
  }
  paintUnlocks();
  document.body.dataset.duty = String(duty.length);
  const agentSig = crew.map(agent => `${agent.id}:${agent.status}:${agent.task}:${agent.lifecycle}:${agent.station}`).join("|")
    + JSON.stringify(settings.preferences.furniture || {});
  if (agentSig !== lastAgents || force) {
    lastAgents = agentSig;
    paintAgents(crew);
    paintFloor(crew);
  }
  const items = visibleItems();
  const inboxSig = items.map(item => `${item.id}:${item.status}:${item.folder || ""}`).join("|")
    + settings.preferences.showRoutine
    + ":" + (office.document().sessionHistory?.length || 0);
  if (inboxSig !== lastInbox || force) {
    lastInbox = inboxSig;
    paintInbox(items);
    paintBoard();
    paintEditor();
    paintPayables();
    paintStats(snap.dayKey);
    paintCabinet();
    paintRooms(snap.activeRoom);
    paintProposals();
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
  const streak = streakFromHistory(office.document().sessionHistory, snap.dayKey);
  paintRing(session);
  if (session) {
    const kind = session.mode === "break" ? "Break" : "Focus";
    const note = session.mode === "break"
      ? "A break does not count as focus and does not extend the streak."
      : "Honest time ignores pauses. Under 60 seconds does not count.";
    $("focus-readout").textContent = `${kind} ${session.status}. ${Math.round(elapsedMs(session, Date.now()) / 1000)}s of ${Math.round(session.plannedMs / 1000)}s. ${note}`;
  } else {
    $("focus-readout").textContent = `Current streak ${streak.current} day(s). Best ${streak.best}. Honest focus blocks: ${office.document().honestCompletions || 0}.`;
  }
  const filedOnCabinet = office.document().items.filter(item => item.status === "active" && item.placed?.station === "filing").length;
  world?.setShelf(filedOnCabinet);
  if (world && document.body.dataset.walk === "true") {
    const pose = world.cameraPosition();
    document.body.dataset.cam = `${pose.x.toFixed(2)},${pose.z.toFixed(2)}`;
  }
  const near = world?.nearest();
  $("interact-prompt").hidden = !near;
  if (near) $("interact-prompt").textContent = `E · ${near.label}`;
}

function visibleItems() {
  const items = office.document().items.filter(item => {
    if (item.status === "trashed") return false;
    if (!settings.preferences.showRoutine && item.kind === "routine") return false;
    return true;
  });
  const pinned = items.filter(item => ["invoice", "quote", "meeting", "bill", "summary", "payable-summary"].includes(item.kind));
  const rest = items.filter(item => !pinned.includes(item)).slice(-24);
  return [...pinned, ...rest].reverse();
}

function paintAgents(agents) {
  const list = $("agent-list");
  const ordered = [...agents].sort((a, b) => Number(b.onDuty) - Number(a.onDuty) || a.index - b.index);
  const duty = ordered.filter(agent => agent.onDuty).length;
  const head = document.getElementById("crew-duty");
  if (head) head.textContent = `${duty} on duty`;
  list.replaceChildren();
  for (const agent of ordered) {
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
    const place = item.folder ? ` · ${item.folder}` : "";
    button.innerHTML = `<strong>${item.title}</strong><span class="meta">${item.kind} · ${item.agentName || "Office"} · ${item.dayKey}${place}</span>`;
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
    const named = line.agentName && String(line.text || "").startsWith(line.agentName);
    li.textContent = named || !line.agentName ? line.text : `${line.agentName}: ${line.text}`;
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
    dot.dataset.station = agent.station;
    dot.dataset.index = String(agent.index % 10);
    const pos = stationPoint(agent);
    const spot = floorPercent(pos.x, pos.z);
    dot.style.left = `${spot.left}%`;
    dot.style.top = `${spot.top}%`;
    dot.textContent = `${agent.name.split(" ").slice(-1)} · ${agent.status}`;
    floorMap.append(dot);
  }
}

function paintBoard() {
  const host = $("work-board");
  host.replaceChildren();
  const tasks = office.document().items.filter(item => item.kind === "task" && item.status === "active" && item.roomId === office.view().activeRoom);
  for (const column of ["BACKLOG", "NEXT", "NOW", "DONE"]) {
    const col = document.createElement("div");
    col.className = "column";
    const title = document.createElement("h3");
    const rows = tasks.filter(item => item.column === column);
    title.textContent = `${column} ${rows.length}`;
    col.append(title);
    for (const card of rows.slice(-4)) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = card.title;
      button.onclick = () => { selectedId = card.id; office.select(card.id); paint(true); };
      col.append(button);
    }
    host.append(col);
  }
}

function paintEditor() {
  const item = office.document().items.find(row => row.id === selectedId && row.status === "active");
  const sig = item ? `${item.id}:${item.total}:${item.fields?.lines?.length || 0}:${item.body}` : "";
  if (sig === editorSig) return;
  editorSig = sig;
  const host = $("editor-body");
  $("editor-title").textContent = item ? item.title : "Record";
  host.replaceChildren();
  if (!item || !["invoice", "quote", "meeting"].includes(item.kind)) {
    const note = document.createElement("p");
    note.className = "fine";
    note.textContent = "Select an invoice, quote, or meeting.";
    host.append(note);
    return;
  }
  if (item.kind === "invoice") {
    const form = document.createElement("form");
    const lines = item.fields?.lines || [];
    lines.forEach((line, index) => {
      const row = document.createElement("div");
      row.className = "row";
      row.innerHTML = `<input data-desc="${index}" value="${escapeAttr(line.description)}" aria-label="Line ${index + 1}"><input data-qty="${index}" value="${line.qty ?? 1}" inputmode="decimal" aria-label="Qty ${index + 1}" style="width:64px"><input data-amt="${index}" value="${line.amount ?? ""}" placeholder="amount" inputmode="decimal" aria-label="Amount ${index + 1}" style="width:88px">`;
      form.append(row);
    });
    const save = document.createElement("button");
    save.type = "submit";
    save.textContent = `Save lines · total ${item.total}`;
    form.append(save);
    form.addEventListener("submit", event => {
      event.preventDefault();
      const next = lines.map((line, index) => ({
        description: form.querySelector(`[data-desc="${index}"]`).value,
        qty: form.querySelector(`[data-qty="${index}"]`).value,
        amount: form.querySelector(`[data-amt="${index}"]`).value,
      }));
      office.editInvoice(item.id, { lines: next });
      editorSig = "";
      paint(true);
      persist();
    });
    const note = document.createElement("p");
    note.className = "fine";
    note.textContent = item.body;
    host.append(form, note);
    return;
  }
  const body = document.createElement("p");
  body.className = "fine";
  body.textContent = item.body || "";
  host.append(body);
}

function paintStats(dayKey) {
  const doc = office.document();
  const streak = streakFromHistory(doc.sessionHistory, dayKey);
  const counts = new Map();
  for (const item of doc.items) {
    if (!item.dayKey || item.kind === "routine" || item.kind === "summary") continue;
    counts.set(item.dayKey, (counts.get(item.dayKey) || 0) + 1);
  }
  const days = [...counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-7);
  const max = Math.max(1, ...days.map(row => row[1]));
  const host = $("stats-wall");
  host.replaceChildren();
  const head = document.createElement("p");
  head.className = "fine";
  head.id = "streak-readout";
  const progress = progressFromHonest(doc.honestCompletions || 0);
  head.textContent = `Level ${progress.level}. ${progress.xp} XP. Lamp ${progress.unlocks.lamp ? "unlocked" : "locks until level 2"}. Plant ${progress.unlocks.plant ? "unlocked" : "locks until level 3"}. Current streak: ${streak.current} day(s). Best streak: ${streak.best}. Honest focus blocks: ${progress.xp / 10}. A break does not add to either.`;
  host.append(head);
  for (const [day, count] of days) {
    const row = document.createElement("div");
    row.className = "bar-row";
    const label = document.createElement("span");
    label.textContent = `${day} · ${count}`;
    const bar = document.createElement("i");
    bar.className = "bar";
    bar.style.width = `${Math.max(6, Math.round(count / max * 100))}%`;
    row.append(label, bar);
    host.append(row);
  }
}

function paintPayables() {
  const host = $("payables-ledger");
  const room = office.view().activeRoom;
  const bills = office.document().items.filter(item => item.kind === "bill" && item.status === "active" && (!item.roomId || item.roomId === room));
  const summary = office.document().items.find(item => item.kind === "payable-summary" && item.roomId === room);
  host.replaceChildren();
  const note = document.createElement("p");
  note.className = "fine";
  note.textContent = summary?.body || "No vendor rows yet. Add one below. Totals stay at 0 until you do.";
  host.append(note);
  if (!bills.length) return;
  const table = document.createElement("table");
  table.innerHTML = "<thead><tr><th>Bill</th><th>Open</th><th>Status</th></tr></thead>";
  const body = document.createElement("tbody");
  for (const bill of bills) {
    const row = summary?.summary?.rows?.find(item => item.id === bill.id);
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${escapeText(bill.label || bill.title)}</td><td>${row ? row.open : bill.amount}</td><td>${row?.status || "—"}</td>`;
    body.append(tr);
  }
  table.append(body);
  host.append(table);
}

function paintRooms(activeRoom) {
  const host = $("room-list");
  $("room-count").textContent = `${adopted.size} in memory / ${building.rooms.length}`;
  const sig = `${activeRoom}:${adopted.size}:${building.rooms.length}`;
  if (host.dataset.sig === sig) return;
  host.dataset.sig = sig;
  host.replaceChildren();
  for (const room of building.rooms) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = adopted.has(room.id) ? `${room.name} · open` : room.name;
    button.setAttribute("aria-pressed", String(room.id === activeRoom));
    button.onclick = () => chooseRoom(room);
    host.append(button);
  }
}

async function chooseRoom(room, keepCamera = false) {
  if (!adopted.has(room.id)) {
    setStatus(`Opening ${room.name}…`);
    try {
      const packed = await fetch(`./data/${room.id}.json`).then(readJson);
      office.adoptRoom(packed);
      adopted.add(room.id);
    } catch {
      setStatus(`${room.name} did not load. The rooms already open were not stopped.`);
      return;
    }
  }
  office.setActiveRoom(room.id);
  const index = building.rooms.findIndex(item => item.id === room.id);
  if (!keepCamera) world?.focusRoom(Math.max(0, index));
  const crew = office.view().agents.filter(agent => agent.roomId === room.id).length;
  setStatus(`Now in ${room.name}. ${crew} people, their own memory and schedule. ${adopted.size} rooms in memory.`);
  lastAgents = "";
  paint(true);
  persist();
}

function paintProposals() {
  const host = $("proposal-list");
  const queued = (office.document().proposals || []).filter(item => item.status === "queued");
  host.replaceChildren();
  if (!queued.length) {
    const li = document.createElement("li");
    const approved = office.document().localSkills?.length || 0;
    li.textContent = approved
      ? `${approved} local shortcut(s) approved. The program was not changed.`
      : "No proposals. Ask for the same thing three times and one shows up here.";
    host.append(li);
    return;
  }
  for (const proposal of queued) {
    const li = document.createElement("li");
    const text = document.createElement("p");
    text.textContent = `${proposal.title}. ${proposal.body}`;
    const row = document.createElement("div");
    row.className = "row";
    const approve = document.createElement("button");
    approve.type = "button";
    approve.textContent = "Approve";
    approve.onclick = () => { office.review(proposal.id, "approve"); paint(true); persist(); setStatus("Approved on this device. The program was not changed."); };
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = "Dismiss";
    dismiss.onclick = () => { office.review(proposal.id, "dismiss"); paint(true); persist(); };
    row.append(approve, dismiss);
    li.append(text, row);
    host.append(li);
  }
}

function escapeAttr(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function escapeText(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

function agendaFor(hour) {
  if (hour < 8) return "Night watch\nBackup and handoff";
  if (hour < 10) return "Standup 09:00\nInbox first";
  if (hour < 12) return "Deep work\nInvoices and quotes";
  if (hour < 14) return "Lunch 12:00\nBack by 13:00";
  if (hour < 17) return "Payables\nPrint and file";
  if (hour < 22) return "Swing shift\nHandoff notes";
  return "Overnight\nLights low";
}

function paintMinimap(activeId) {
  const host = $("minimap");
  if (!host) return;
  const index = Math.max(0, building.rooms.findIndex(room => room.id === activeId));
  if (host.dataset.sig === String(index)) return;
  host.dataset.sig = String(index);
  host.replaceChildren();
  FLOOR.forEach((name, slot) => {
    const button = document.createElement("button");
    button.type = "button";
    const room = building.rooms[slot];
    button.textContent = room ? room.name : name;
    button.setAttribute("aria-pressed", String(slot === index));
    button.onclick = () => {
      const room = building.rooms[slot];
      if (room) chooseRoom(room);
    };
    host.append(button);
  });
}

function rememberProps() {
  propUndo.push(structuredClone(office.document().props || []));
  if (propUndo.length > 12) propUndo.shift();
}

function spawnProp(kind) {
  rememberProps();
  const prop = { id: `prop-${Date.now().toString(36)}`, kind, x: 0.15, z: 2.55, rot: 0.6, link: "" };
  office.document().props.push(prop);
  world?.spawnProp(prop);
  heldProp = prop.id;
  persist();
  setStatus(`Spawned a ${kind}. Drag it. R rotates.`);
}

function duplicateProp() {
  const source = office.document().props.find(item => item.id === heldProp) || office.document().props.at(-1);
  if (!source) { setStatus("Spawn something before duplicating it."); return; }
  rememberProps();
  const prop = { ...source, id: `prop-${Date.now().toString(36)}`, x: source.x + 0.4, link: "" };
  office.document().props.push(prop);
  world?.spawnProp(prop);
  heldProp = prop.id;
  persist();
}

function linkProp() {
  const props = office.document().props;
  const last = props.filter(item => item.id !== heldProp).at(-1);
  const current = props.find(item => item.id === heldProp);
  if (!last || !current) { setStatus("Spawn two props, then link them."); return; }
  rememberProps();
  const link = current.link || last.link || `link-${Date.now().toString(36)}`;
  current.link = link;
  last.link = link;
  world?.loadProps(props);
  persist();
  setStatus("Linked. Dragging one moves the other.");
}

function deleteProp() {
  if (!heldProp) { setStatus("Select a spawned prop first."); return; }
  rememberProps();
  office.document().props = office.document().props.filter(item => item.id !== heldProp);
  world?.loadProps(office.document().props);
  heldProp = null;
  persist();
  setStatus("Deleted that prop.");
}

function undoProp() {
  const prev = propUndo.pop();
  if (!prev) { setStatus("Nothing to undo."); return; }
  office.document().props = prev;
  world?.loadProps(prev);
  persist();
  setStatus("Undid the last prop change.");
}

function saveRecipe() {
  const item = office.document().items.find(row => row.id === selectedId && row.status === "active");
  if (!item) { setStatus("Select a card before saving a copy recipe."); return; }
  office.document().copyRecipes = appendRecipeStep(office.document().copyRecipes, item.kind);
  persist();
  const count = office.document().copyRecipes[0].steps.length;
  setStatus(`Recipe step ${count}: copy a ${item.kind}.`);
}

function runRecipe() {
  const steps = office.document().copyRecipes?.[0]?.steps || [];
  if (!steps.length) { setStatus("No copy recipe yet."); return; }
  let copied = 0;
  for (const step of steps) {
    const item = [...office.document().items].reverse().find(row => row.kind === step.kind && row.status === "active");
    if (!item) continue;
    voidCopy(item.id);
    copied += 1;
  }
  setStatus(copied ? `Copied ${copied} recipe step${copied === 1 ? "" : "s"}.` : "No active cards match this recipe.");
}

function paintUnlocks() {
  const progress = progressFromHonest(office?.document()?.honestCompletions || 0);
  for (const button of document.querySelectorAll("[data-spawn]")) {
    const kind = button.dataset.spawn;
    const locked = Object.hasOwn(progress.unlocks, kind) && !progress.unlocks[kind];
    button.disabled = locked;
    button.title = locked ? `Unlocks at level ${kind === "lamp" ? 2 : 3}` : "";
  }
}

let tourTimer = 0;
function startDayTour() {
  const stops = [
    { minute: 395, room: 0 },
    { minute: 600, room: 0 },
    { minute: 700, hall: true },
    { minute: 840, room: 2 },
    { minute: 1080, room: 6 },
    { minute: 1320, room: 0 },
  ];
  let step = 0;
  clearInterval(tourTimer);
  const hop = () => {
    const stop = stops[step];
    office.scrubToMinute(stop.minute);
    if (stop.hall) world?.focusHall();
    else {
      const room = building.rooms[stop.room];
      if (room) void chooseRoom(room);
    }
    paint(true);
    step += 1;
    if (step >= stops.length) {
      clearInterval(tourTimer);
      setStatus("Day tour finished.");
    }
  };
  hop();
  tourTimer = setInterval(hop, 2400);
  setStatus("Day tour. Dawn, morning, afternoon, evening, night.");
}

function stationPoint(agent) {
  return placedStation(agent.station, agent.index % 10, settings.preferences.furniture);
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

function paintRing(session) {
  const ring = $("focus-ring");
  if (!session) {
    ring.hidden = true;
    return;
  }
  ring.hidden = false;
  const elapsed = elapsedMs(session, Date.now());
  const planned = Math.max(1, session.plannedMs || 1);
  const fraction = Math.max(0, Math.min(1, elapsed / planned));
  const length = 2 * Math.PI * 52;
  const arc = $("focus-arc");
  arc.style.strokeDasharray = String(length);
  arc.style.strokeDashoffset = String(length * (1 - fraction));
  arc.style.stroke = session.mode === "break" ? "#8c3a2f" : "#1f6b4a";
  $("focus-ring-label").textContent = session.mode === "break" ? "Break" : "Focus";
  const left = Math.max(0, Math.ceil((planned - elapsed) / 1000));
  $("focus-ring-time").textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

function beginBreak(minutes) {
  const result = office.startBreak(minutes, Date.now());
  setStatus(result.message || result.error);
  paint(true);
  persist();
}

function cabinetStatus() {
  const filed = office.document().items.filter(item => item.status === "active" && item.folder);
  if (!filed.length) return "Filing cabinet is empty. Drag a card onto it, or onto File.";
  return `Filing cabinet. ${filed.length} card(s): ${filed.slice(0, 3).map(item => item.title).join(", ")}.`;
}

function paintCabinet() {
  const host = $("cabinet");
  const filed = office.document().items.filter(item => item.status === "active" && item.folder);
  host.replaceChildren();
  if (!filed.length) {
    const empty = document.createElement("p");
    empty.className = "fine";
    empty.id = "cabinet-empty";
    empty.textContent = "Cabinet is empty. Drag a card onto File, or onto the cabinet in the room.";
    host.append(empty);
    return;
  }
  const groups = new Map();
  for (const item of filed) {
    const name = item.folder;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  for (const [name, rows] of groups) {
    const heading = document.createElement("p");
    heading.className = "fine";
    heading.textContent = `${name} · ${rows.length}`;
    const list = document.createElement("ul");
    list.id = name === "Master Records" ? "cabinet-master" : "cabinet-working";
    for (const item of rows) {
      const li = document.createElement("li");
      li.textContent = `${item.title} · placed on ${item.placed?.station || "filing"}`;
      list.append(li);
    }
    host.append(heading, list);
  }
}

function voidFile(id, folder, station) {
  const result = office.file(id, folder, station);
  if (result.ok) world?.openDrawers();
  setStatus(result.ok ? `Filed “${result.item.title}” under ${result.item.folder}.` : result.error);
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
  const thread = office.addThread({
    id: `thread-${Date.now().toString(36)}`,
    spot: feedbackSpot,
    highlight: shotRect,
    image: img.src || null,
    captureNote: $("feedback-capture").textContent,
    revisions: [{ at: new Date().toISOString(), text, source: "typed", role: "owner" }],
    status: "open",
    createdAt: new Date().toISOString(),
  });
  activeThread = thread.id;
  $("feedback-proposal").textContent = thread.proposal || "";
  $("feedback-text").value = "";
  setStatus(thread.proposal || "Feedback note saved.");
  persist();
}

function pushFeedback(accept) {
  if (!activeThread) { setStatus("Save a note before pushing back."); return; }
  const text = accept ? "accept" : $("feedback-text").value.trim();
  if (!text) { setStatus("Say what to change, or accept the proposal."); return; }
  const result = office.argueThread(activeThread, text, new Date().toISOString());
  $("feedback-proposal").textContent = result.reply;
  $("feedback-text").value = "";
  setStatus(result.reply);
  if (result.accepted) $("feedback-dialog").close();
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
  $("auto-continue").checked = settings.preferences.autoContinue;
  $("ambient").checked = false;
  $("fps-toggle").setAttribute("aria-pressed", String(settings.preferences.showFps));
  $("perf-readout").hidden = !settings.preferences.showFps;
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
