// cf.attr.v1=Q0FWRU1BTiBGT0NVU3xLSUFSQSBMWU5OLVJPU0UuIFNNSVRI
// Camp geography and deadline math. No DOM.

export const COLS = 20;
export const ROWS = 15;
export const STREAMS = [
  "chat_command", "hp_install", "sidecar", "receipt", "security",
  "priority_logic", "public_finance", "archive", "research", "real_operations",
];

const SOLID = new Set(["cliff", "wall", "tree", "cactus", "water", "house", "rock", "monolith", "cave"]);

export const CAMP_ROWS = [
  "####################",
  "#TT......~~.....TT.#",
  "#T......~~~~......T#",
  "#.......~~~~.......#",
  "#..M....~~~~....C..#",
  "#.......B~~=.......#",
  "#..HHD.............T",
  "#..RR..............#",
  "#..F..S....X....W..#",
  "#..................#",
  "#......U......K....#",
  "#.............N....#",
  "#..P...............#",
  "#..................#",
  "########..##########",
];

const GLYPH = {
  "#": "cliff", ".": "floor", "T": "tree", "~": "water", "=": "bridge",
  "C": "cactus", "M": "monolith", "H": "house", "D": "door", "R": "roof",
  "F": "torch", "S": "sign", "X": "cairn", "W": "box", "U": "rune",
  "K": "bone", "N": "cave", "P": "bread",
};

export function campMap() {
  const rows = CAMP_ROWS.map((row) => [...row].map((glyph) => GLYPH[glyph] || "floor"));
  if (rows.length !== ROWS || rows.some((row) => row.length !== COLS)) throw new Error("camp map size");
  return rows;
}

export function tileAt(map, x, y) {
  const col = Math.floor(x / 8);
  const row = Math.floor(y / 8);
  if (row < 0 || col < 0 || row >= ROWS || col >= COLS) return "cliff";
  return map[row][col];
}

export function blocked(map, x, y) {
  return SOLID.has(tileAt(map, x, y));
}

export function tryMove(map, x, y, dx, dy) {
  const nextX = Math.max(0, Math.min(COLS * 8 - 8, x + dx));
  const nextY = Math.max(0, Math.min(ROWS * 8 - 8, y + dy));
  const feet = [
    [nextX + 1, nextY + 7],
    [nextX + 6, nextY + 7],
    [nextX + 1, nextY + 14],
    [nextX + 6, nextY + 14],
  ];
  if (feet.some(([px, py]) => blocked(map, px, py))) return { x, y, moved: false };
  return { x: nextX, y: nextY, moved: nextX !== x || nextY !== y };
}

export function adjacentObject(map, x, y) {
  const col = Math.floor((x + 4) / 8);
  const row = Math.floor((y + 12) / 8);
  const found = [];
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const tile = map[row + dy]?.[col + dx];
      if (tile && OBJECTS[tile]) found.push({ tile, id: OBJECTS[tile], col: col + dx, row: row + dy });
    }
  }
  return found[0] || null;
}

export const OBJECTS = {
  torch: "fire",
  sign: "quest-board",
  box: "bench",
  monolith: "watchtower",
  cairn: "signal-fire",
  rune: "scribe",
  cave: "far-cave",
  bone: "wand",
  door: "stash",
  bread: "stash",
};

export function clockPhase(now) {
  const hour = new Date(now).getHours();
  const night = hour >= 20 || hour < 6;
  return { hour, night, grade: night ? "night" : "day" };
}

export function dayNumber(foundedAt, now) {
  const start = new Date(foundedAt);
  start.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.max(1, Math.floor((today.getTime() - start.getTime()) / 86400000) + 1);
}

export function daysUntil(date, now) {
  if (!date) return null;
  const [year, month, day] = date.split("-").map(Number);
  const due = new Date(year, month - 1, day);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

export function hordeState(quests, now, windowDays = 7) {
  const open = (quests || []).filter((quest) => quest.status !== "completed" && quest.dueDate);
  const upcoming = open.filter((quest) => {
    const days = daysUntil(quest.dueDate, now);
    return days != null && days >= 0 && days <= windowDays;
  });
  const overdue = open.filter((quest) => daysUntil(quest.dueDate, now) < 0);
  return {
    count: upcoming.length,
    nearest: upcoming.reduce((best, quest) => Math.min(best, daysUntil(quest.dueDate, now)), windowDays),
    redMoon: upcoming.some((quest) => daysUntil(quest.dueDate, now) === 0),
    breached: overdue.length,
    overdue: overdue.map((quest) => quest.id),
  };
}

export function wallTier(focusMinutes) {
  if (focusMinutes >= 300) return "iron";
  if (focusMinutes >= 100) return "stone";
  return "palisade";
}

export function mapRegistry(data) {
  const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return STREAMS.map((stream) => ({
    stream,
    sites: tasks.filter((task) => task.stream === stream).map((task) => {
      const unmet = (task.depends_on || []).filter((id) => byId.get(id)?.status !== "verified");
      return {
        id: task.id,
        title: task.title,
        status: task.status,
        priority: task.priority,
        depends_on: task.depends_on || [],
        evidence: typeof task.evidence === "string" ? task.evidence : "",
        physical_hp_required: task.physical_hp_required === true,
        lit: task.status === "verified",
        fog: task.status !== "verified",
        rubble: unmet.length > 0,
        unmet,
      };
    }),
  }));
}

export function elderSuggestion(regions) {
  for (const region of regions || []) {
    const next = region.sites.find((site) => !site.lit && !site.rubble);
    if (next) {
      return {
        source: "registry.json",
        engine: false,
        text: `From the published registry, not the decision engine: ${next.id} ${next.title} in ${region.stream}.`,
        taskId: next.id,
      };
    }
  }
  return {
    source: "none",
    engine: false,
    text: "The decision engine is not running here. Ask me at the Camp Server.",
    taskId: "",
  };
}

export const PORTALS = [
  { id: "mission", label: "Mission Control", href: "../mission-control/" },
  { id: "clarity", label: "Clarity Card", href: "../clarity-card/" },
  { id: "vault", label: "Link Vault", href: "../link-vault/" },
  { id: "updates", label: "Updates", href: "../updates/" },
  { id: "dreamkiller", label: "Dreamkiller", href: "../dreamkiller/" },
];
