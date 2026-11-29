// cf.attr.v1=Q0FWRU1BTiBGT0NVU3xLSUFSQSBMWU5OLVJPU0UuIFNNSVRI
// Hand-authored 8x8 accessory marks in the same four shades as art.py.
// They sit on the Wayfarer's map tile. They are not redraws of those tiles.

export const MARKS = {
  builder: ["00033000", "00333300", "03311330", "03111130", "03111130", "03311330", "00333300", "00033000"],
  runner: ["00030000", "00333000", "00323000", "00030000", "00030000", "00030000", "00000000", "00000000"],
  scout: ["00300300", "03333330", "03300330", "03000030", "03300330", "03333330", "00300300", "00000000"],
};

for (const rows of Object.values(MARKS)) {
  if (rows.length !== 8 || rows.some((row) => !/^[0-3]{8}$/.test(row))) throw new Error("bad crew mark");
}

export const CREW = [
  { id: "builder", name: "Builder", role: "automation and install", streams: ["hp_install", "chat_command"], mark: "builder" },
  { id: "runner", name: "Runner", role: "relay and receipts", streams: ["receipt", "sidecar", "real_operations"], mark: "runner" },
  { id: "scout", name: "Scout", role: "research", streams: ["research", "archive"], mark: "scout" },
];

export function levelFor(xp) {
  return 1 + Math.floor(Math.max(0, xp) / 100);
}

export function lootFor(minutes, tier) {
  const proven = tier === "evidence" || tier === "proof";
  return {
    name: proven ? `${tier} bundle` : "unproven scrap",
    proven,
    xp: Math.max(1, Math.round(minutes)) * (proven ? 2 : 1),
    note: proven ? "Evidence is attached." : "Completed without evidence. Shown as unproven.",
  };
}

export function crewPositions(camp, now) {
  const mood = camp.mood || "idle";
  const tick = Math.floor(now / 400);
  const home = { builder: [32, 72], runner: [112, 40], scout: [48, 96] };
  const work = { builder: [136, 24], runner: [24, 64], scout: [136, 96] };
  const fire = [72, 64];
  return CREW.map((member, index) => {
    let [x, y] = home[member.id];
    let pose = "idle";
    if (mood === "focus" && camp.assigned === member.id) {
      [x, y] = work[member.id];
      pose = tick % 2 ? "walk" : "idle";
    } else if (mood === "focus") {
      x += (tick + index) % 2;
      pose = "idle";
    } else if (mood === "break") {
      x = fire[0] + index * 10;
      y = fire[1];
      pose = "sit";
    } else if (mood === "complete") {
      x = fire[0] + index * 10;
      y = fire[1] - (tick % 2 ? 2 : 0);
      pose = "hop";
    } else if (mood === "error") {
      x = member.id === "runner" ? 24 : fire[0] + index * 8;
      y = member.id === "runner" ? 64 : fire[1] + 8;
      pose = "huddle";
    } else if (mood === "horde") {
      x = 16 + index * 40;
      y = 104;
      pose = "wall";
    } else {
      x += (tick + index) % 5 === 0 ? 2 : 0;
    }
    return { ...member, x, y, pose, level: levelFor(camp.xp?.[member.id] || 0) };
  });
}

export function pipPosition(player, now) {
  const lag = 10;
  return {
    x: Math.max(0, player.x - lag),
    y: player.y + 2 + (Math.floor(now / 500) % 2),
  };
}
