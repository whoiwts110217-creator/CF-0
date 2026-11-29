// cf.attr.v1=Q0FWRU1BTiBGT0NVU3xLSUFSQSBMWU5OLVJPU0UuIFNNSVRI
// Integer-scaled Dreamkiller tiles. No smoothing.

import { PALETTE, TILES, heroTiles } from "./characters.mjs";
import { MARKS } from "./crew.mjs";
import { COLS, ROWS } from "./world.mjs";

function blit(ctx, rows, x, y, scale, transparentZero) {
  rows.forEach((row, py) => {
    [...row].forEach((shade, px) => {
      const value = Number(shade);
      if (transparentZero && value === 0) return;
      ctx.fillStyle = value === 0 ? PALETTE[0] : PALETTE[value];
      ctx.fillRect(x + px * scale, y + py * scale, scale, scale);
    });
  });
}

export function drawTile(ctx, name, x, y, scale) {
  const rows = TILES[name];
  if (!rows) return;
  blit(ctx, rows, x, y, scale, false);
}

export function drawHero(ctx, x, y, scale, frame) {
  const [head, body] = heroTiles(frame === "walk" ? "walk" : "idle");
  blit(ctx, TILES[head], x, y, scale, true);
  blit(ctx, TILES[body], x, y + 8 * scale, scale, true);
}

export function drawPerson(ctx, x, y, scale, mark) {
  blit(ctx, TILES.player, x, y, scale, false);
  if (mark && MARKS[mark]) blit(ctx, MARKS[mark], x, y - 8 * scale, scale, true);
}

export function drawWorld(ctx, view) {
  const { map, scale, cameraX, cameraY, night, grain } = view;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = night ? "#182c2c" : PALETTE[0];
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      drawTile(ctx, map[row][col], col * 8 * scale - cameraX, row * 8 * scale - cameraY, scale);
    }
  }
  if (night && !grain) {
    ctx.fillStyle = "rgba(8, 16, 28, 0.28)";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
}
