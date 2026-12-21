/** Room plan in meters. Original layout, shared by the 3D view and the 2D fallback. */

export const ROOM = { minX: -8, maxX: 8, minZ: -6, maxZ: 6, height: 3.15 };
export const ROOM_PITCH = 12;

export const DESKS = Array.from({ length: 10 }, (_, i) => ({
  x: -6 + (i % 5) * 3,
  z: i < 5 ? -2.2 : 1.25,
}));

export const STATIONS = {
  entrance: { x: 0, z: 5.1, label: "Door" },
  inbox: { x: -6.2, z: 4.2, label: "Inbox" },
  whiteboard: { x: -7.55, z: -0.3, label: "Whiteboard" },
  phone: { x: 0.1, z: -4.55, label: "Phone" },
  copier: { x: 1.8, z: 3.15, label: "Photocopier" },
  trash: { x: 3.3, z: 3.15, label: "Trash" },
  filing: { x: -3.4, z: 3.05, label: "Filing cabinet" },
  fridge: { x: 6.65, z: -4.5, label: "Fridge" },
  microwave: { x: 5.05, z: -4.5, label: "Microwave" },
  feedback: { x: -4.55, z: 4.65, label: "Feedback box" },
  desk: { x: 0, z: 0, label: "Desk" },
};

export function stationPosition(station, index = 0) {
  if (station === "desk") {
    const desk = DESKS[index] || DESKS[0];
    return { x: desk.x, z: desk.z + 0.78 };
  }
  const base = STATIONS[station] || STATIONS.inbox;
  if (station === "inbox") return { x: -0.4 + (index % 3) * 0.7, z: 2.35 };
  if (station === "entrance") return { x: -1.2 + (index % 4) * 0.8, z: 2.15 };
  if (station === "whiteboard") return { x: -2.2 + (index % 4) * 0.85, z: -1.45 };
  const col = index % 3;
  return { x: base.x + (col - 1) * 0.38, z: base.z + Math.floor(index / 3) * 0.32 };
}

/** Standing spot after a saved furniture move. The offset from the piece stays. */
export function placedStation(station, index = 0, layout) {
  const spot = stationPosition(station, index);
  const id = station === "desk" ? `desk-${index}` : (station === "copier" || station === "filing" ? station : null);
  const pose = id && layout ? layout[id] : null;
  const x = Number(pose?.x);
  const z = Number(pose?.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return spot;
  const origin = station === "desk"
    ? (DESKS[index] || DESKS[0])
    : STATIONS[station];
  return { x: x + (spot.x - origin.x), z: z + (spot.z - origin.z) };
}

export function floorPercent(x, z) {
  const left = ((x - ROOM.minX) / (ROOM.maxX - ROOM.minX)) * 100;
  const top = ((z - ROOM.minZ) / (ROOM.maxZ - ROOM.minZ)) * 100;
  return { left, top };
}
