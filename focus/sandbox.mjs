// cf.attr.v1=Q0FWRU1BTiBGT0NVU3xLSUFSQSBMWU5OLVJPU0UuIFNNSVRI
// Contraption engine. Pulses only. Relay actions stay gated.

export const TRIGGERS = ["expedition-ended", "break-ended", "quest-completed", "receipt-verified", "button", "horde-near", "health-stale"];
export const ACTIONS = ["start-focus", "stop-focus", "create-quest", "assign-crew", "queue-ping", "notify", "open-link", "write-note", "set-setting", "raise-cairn"];
export const LOGIC = ["and", "or", "not", "delay", "counter", "cooldown", "gate"];

const RELAY = new Set(["queue-ping"]);
const MAX_HOPS = 8;

export function starterContraption() {
  return {
    name: "Expedition smoke",
    armed: false,
    dryRun: true,
    nodes: [
      { id: "t1", kind: "trigger", type: "expedition-ended" },
      { id: "a1", kind: "action", type: "queue-ping" },
      { id: "t2", kind: "trigger", type: "receipt-verified" },
      { id: "g1", kind: "logic", type: "gate", open: true },
      { id: "a2", kind: "action", type: "raise-cairn" },
    ],
    wires: [
      { id: "w1", from: "t1", to: "a1" },
      { id: "w3", from: "t2", to: "g1" },
      { id: "w4", from: "g1", to: "a2" },
    ],
  };
}

function matches(node, event) {
  if (node.kind !== "trigger") return false;
  return node.type === event.type;
}

export function stepContraption(graph, event, memory = {}, options = {}) {
  const nodes = new Map((graph.nodes || []).map((node) => [node.id, node]));
  const wires = graph.wires || [];
  const sparks = [];
  const actions = [];
  const logs = [];
  const seen = new Map();
  let relayAt = memory.relayAt || 0;
  const now = options.now || 0;
  const queue = [];
  for (const node of nodes.values()) {
    if (matches(node, event)) queue.push({ id: node.id, hops: 0 });
  }
  const pulsed = new Set(queue.map((item) => item.id));
  let guard = 0;
  while (queue.length && guard < 40) {
    guard += 1;
    const current = queue.shift();
    const node = nodes.get(current.id);
    if (!node) continue;
    const visits = (seen.get(node.id) || 0) + 1;
    seen.set(node.id, visits);
    if (visits > 2 || current.hops > MAX_HOPS) {
      logs.push({ id: node.id, reason: "loop-bounded" });
      continue;
    }
    if (node.kind === "logic") {
      if (node.type === "gate" && node.open === false) {
        logs.push({ id: node.id, reason: "gate-closed" });
        continue;
      }
      if (node.type === "not") {
        /* a pulse arriving is inverted into no further pulse */
        logs.push({ id: node.id, reason: "not-inverted" });
        continue;
      }
      if (node.type === "cooldown" && now - (memory[`cool:${node.id}`] || 0) < (node.ms || 60000)) {
        logs.push({ id: node.id, reason: "cooldown" });
        continue;
      }
      if (node.type === "cooldown") memory[`cool:${node.id}`] = now;
      if (node.type === "counter") {
        memory[`count:${node.id}`] = (memory[`count:${node.id}`] || 0) + 1;
        if (memory[`count:${node.id}`] < (node.need || 2)) continue;
      }
      if (node.type === "delay") {
        memory[`delay:${node.id}`] = { at: now + (node.ms || 1000), hops: current.hops };
        logs.push({ id: node.id, reason: "delayed" });
        continue;
      }
    }
    if (node.kind === "action") {
      if (RELAY.has(node.type)) {
        if (options.dryRun || graph.dryRun) {
          logs.push({ id: node.id, reason: "dry-run" });
          sparks.push(...wires.filter((wire) => wire.to === node.id).map((wire) => wire.id));
          continue;
        }
        if (!graph.armed) {
          logs.push({ id: node.id, reason: "disarmed" });
          continue;
        }
        if (!options.token) {
          logs.push({ id: node.id, reason: "DEMO: no token, ping was not sent" });
          continue;
        }
        if (relayAt && now - relayAt < 60000) {
          logs.push({ id: node.id, reason: "rate-limited" });
          continue;
        }
        relayAt = now;
      }
      actions.push({ id: node.id, type: node.type, config: node.config || {} });
    }
    for (const wire of wires.filter((item) => item.from === node.id)) {
      sparks.push(wire.id);
      if (!pulsed.has(wire.to)) {
        pulsed.add(wire.to);
        queue.push({ id: wire.to, hops: current.hops + 1 });
      }
    }
  }
  memory.relayAt = relayAt;
  return { sparks, actions, logs, memory };
}

export function validatePack(pack) {
  const errors = [];
  if (!pack || pack.schema !== "cf.focus.pack.v1") errors.push("schema");
  if (pack && JSON.stringify(pack).length > 100000) errors.push("too-large");
  for (const prop of pack?.props || []) {
    if (!prop.id || !prop.tile) errors.push("prop");
  }
  return { ok: errors.length === 0, errors };
}
