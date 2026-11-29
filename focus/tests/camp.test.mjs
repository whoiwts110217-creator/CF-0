import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { TILES } from "../characters.mjs";
import { MARKS, lootFor, levelFor, crewPositions } from "../crew.mjs";
import { buildJob, validateJob, contentsBody, parseReceipt, receiptPhase, healthFlame, WAR_HORN } from "../cf0.mjs";
import { stepContraption, starterContraption, validatePack, TRIGGERS, ACTIONS, LOGIC } from "../sandbox.mjs";
import { campMap, tryMove, mapRegistry, hordeState, dayNumber, clockPhase, wallTier, elderSuggestion } from "../world.mjs";

const NOW = Math.floor(Date.now() / 1000);
const ID = "11111111-1111-4111-8111-111111111111";

test("relay jobs match the public inbox schema and nothing else", () => {
  const job = buildJob("ping", NOW, ID);
  assert.equal(validateJob(job, NOW), "");
  assert.equal(validateJob(buildJob("ping", NOW, ID), NOW + 90000), "expired_or_future");
  assert.throws(() => buildJob("format", NOW, ID), /action_not_allowed/);
  assert.equal(validateJob({ ...job, args: { cmd: "dir" } }, NOW), "invalid_arguments");
  const body = contentsBody(job);
  assert.equal(body.path, `command_queue/inbox/${ID}.json`);
  const decoded = JSON.parse(Buffer.from(body.content, "base64").toString());
  assert.equal(decoded.action, "ping");
  assert.deepEqual(decoded.args, {});
  assert.equal(receiptPhase(job, null, NOW), "submitted");
  assert.equal(receiptPhase(job, null, job.expires + 1), "expired");
  assert.equal(receiptPhase(job, parseReceipt('{"v":1,"id":"' + ID + '","status":"completed","result":{"pong":true}}'), NOW), "verified");
  assert.equal(receiptPhase(job, parseReceipt("{"), NOW), "received");
  assert.equal(healthFlame(null, NOW, NOW * 1000).flame, "out");
  assert.equal(WAR_HORN.some((line) => /cannot stop/i.test(line)), true);
});

test("contraptions stay bounded, dry, and disarmed", () => {
  assert.ok(TRIGGERS.length >= 5);
  assert.ok(ACTIONS.length >= 5);
  assert.ok(LOGIC.length >= 4);
  const graph = starterContraption();
  const dry = stepContraption(graph, { type: "expedition-ended" }, {}, { now: 1000, dryRun: true, token: "secret" });
  assert.equal(dry.actions.length, 0);
  assert.ok(dry.logs.some((log) => log.reason === "dry-run"));
  const live = { ...graph, dryRun: false, armed: true };
  const sent = stepContraption(live, { type: "expedition-ended" }, {}, { now: 1000, token: "local-only" });
  assert.deepEqual(sent.actions.map((action) => action.type), ["queue-ping"]);
  const again = stepContraption(live, { type: "expedition-ended" }, sent.memory, { now: 2000, token: "local-only" });
  assert.equal(again.actions.length, 0);
  assert.ok(again.logs.some((log) => log.reason === "rate-limited"));
  const noToken = stepContraption(live, { type: "expedition-ended" }, {}, { now: 9000 });
  assert.match(noToken.logs.map((log) => log.reason).join(" "), /DEMO/);
  const cairn = stepContraption(live, { type: "receipt-verified" }, {}, { now: 9000, token: "local-only" });
  assert.deepEqual(cairn.actions.map((action) => action.type), ["raise-cairn"]);
  const loop = stepContraption({
    armed: false,
    nodes: [
      { id: "t", kind: "trigger", type: "button" },
      { id: "a", kind: "logic", type: "or" },
      { id: "b", kind: "logic", type: "or" },
    ],
    wires: [{ id: "ta", from: "t", to: "a" }, { id: "ab", from: "a", to: "b" }, { id: "ba", from: "b", to: "a" }],
  }, { type: "button" }, {}, { now: 1 });
  assert.ok(loop.logs.some((log) => log.reason === "loop-bounded") || loop.sparks.length < 20);
  assert.equal(validatePack({ schema: "nope" }).ok, false);
});

test("the camp map, registry, horde and crew use real records", () => {
  const map = campMap();
  const stuck = tryMove(map, 8, 8, -8, 0);
  assert.equal(stuck.moved, false);
  const open = tryMove(map, 40, 40, 4, 0);
  assert.equal(open.moved, true);
  const registry = JSON.parse(readFileSync(new URL("../../automation_200/registry.json", import.meta.url), "utf8"));
  const regions = mapRegistry(registry);
  assert.equal(regions.length, 10);
  assert.equal(regions.reduce((sum, region) => sum + region.sites.length, 0), 200);
  const elder = elderSuggestion(regions);
  assert.match(elder.text, /not the decision engine|Camp Server/);
  const today = new Date();
  const iso = (offset) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  const horde = hordeState([{ id: "q", status: "active", dueDate: iso(0) }], Date.now(), 7);
  assert.equal(horde.redMoon, true);
  assert.equal(wallTier(20), "palisade");
  assert.equal(wallTier(120), "stone");
  assert.equal(dayNumber(Date.now() - 3 * 86400000, Date.now()) >= 3, true);
  assert.equal(clockPhase(new Date(2026, 10, 29, 23, 0).getTime()).night, true);
  const loot = lootFor(25, "guess");
  assert.equal(loot.proven, false);
  assert.equal(levelFor(lootFor(25, "proof").xp) >= 1, true);
  const crew = crewPositions({ mood: "focus", assigned: "runner", xp: { runner: 250 } }, Date.now());
  assert.equal(crew.find((member) => member.id === "runner").level, 3);
  assert.equal(MARKS.builder.length, 8);
  assert.ok(TILES.torch && TILES.pip && TILES.hero_walk_body);
});
