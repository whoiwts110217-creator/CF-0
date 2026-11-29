// Pixel people copied exactly from archive/concepts/dreamkiller/rom_v0_2/art.py.
// 0 is empty on the Wayfarer sprites. 1 is the light tile paper, 2 and 3 are the figure.
// Palette is the DMG screen order the ROM selects with BGP/OBP0 0xE4.

export const SOURCE = "archive/concepts/dreamkiller/rom_v0_2/art.py";

export const TILES = {
  player: ["11122111", "11233211", "11233211", "11133111", "11233211", "12333321", "12322321", "11211211"],
  pip: ["12111211", "13311331", "12333321", "12323321", "13333331", "11333311", "12322321", "11211211"],
  enemy: ["11111111", "11233211", "12333321", "13232331", "13333331", "12333321", "13133131", "11111111"],
  hero_idle_head: ["00022000", "00233200", "02333320", "02332320", "02333320", "00233200", "00133100", "00233200"],
  hero_idle_body: ["00233200", "02333320", "23333332", "23333332", "02333320", "02322320", "01200210", "02000200"],
  hero_walk_head: ["00022000", "00233200", "02333320", "02332320", "02333320", "00233200", "00133100", "00233200"],
  hero_walk_body: ["00233200", "02333320", "23333332", "23333332", "02333320", "02322320", "01002010", "10000200"],
};

export const PEOPLE = [
  { id: "wayfarer", label: "Wayfarer" },
  { id: "pip", label: "Pip" },
  { id: "player", label: "Wayfarer, map tile" },
  { id: "shade", label: "Shade" },
];

const INK = ["transparent", "#c5d86a", "#306230", "#0f380f"];

export function moodForTimer(timer) {
  if (!timer) return "idle";
  if (timer.awaitingChoice) return "complete";
  if (timer.status === "running" && timer.mode !== "focus") return "break";
  if (timer.status === "running") return "focus";
  if (timer.status === "paused") return "paused";
  return "idle";
}

export function heroTiles(frame) {
  const step = frame === "walk" ? "walk" : "idle";
  return [`hero_${step}_head`, `hero_${step}_body`];
}

function cells(name, transparentZero) {
  const rows = TILES[name];
  const dots = [];
  rows.forEach((row, y) => {
    [...row].forEach((shade, x) => {
      const value = Number(shade);
      if (transparentZero && value === 0) return;
      dots.push({ x, y, fill: INK[value] });
    });
  });
  return dots;
}

function piece(name, originX, originY, tall) {
  const names = tall ? heroTiles(name) : [name];
  const dots = [];
  names.forEach((tile, index) => {
    for (const dot of cells(tile, tall)) dots.push({ ...dot, x: dot.x + originX, y: dot.y + originY + index * 8 });
  });
  return dots;
}

export function layoutCast(mood, frame) {
  const step = mood === "focus" && frame === "walk" ? "walk" : "idle";
  const order = mood === "break"
    ? ["pip", "wayfarer", "player", "shade"]
    : ["wayfarer", "pip", "player", "shade"];
  const dots = [];
  let x = 0;
  const placed = [];
  for (const id of order) {
    const tall = id === "wayfarer";
    const originY = tall ? 0 : 8;
    const width = 8;
    dots.push(...piece(tall ? step : id === "shade" ? "enemy" : id, x, originY, tall));
    placed.push({ id, x, y: originY, tall });
    x += width + 1;
  }
  return { width: x - 1, height: 16, dots, placed, label: "Wayfarer, Pip, the map Wayfarer, and the Shade from Dreamkiller" };
}

export function drawCast(doc, mood, frame) {
  const layout = layoutCast(mood, frame);
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", layout.label);
  for (const dot of layout.dots) {
    const rect = doc.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", String(dot.x));
    rect.setAttribute("y", String(dot.y));
    rect.setAttribute("width", "1");
    rect.setAttribute("height", "1");
    rect.setAttribute("fill", dot.fill);
    svg.append(rect);
  }
  return svg;
}
