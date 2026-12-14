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
  copier: { x: 5.55, z: 4.35, label: "Photocopier" },
  trash: { x: 4.05, z: 4.5, label: "Trash" },
  filing: { x: 7.15, z: 0.35, label: "Filing cabinet" },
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
  if (station === "whiteboard") {
    return { x: -6.85, z: -2.15 + (index % 6) * 0.72 };
  }
  if (station === "entrance") {
    return { x: -1.8 + (index % 5) * 0.9, z: base.z };
  }
  const col = index % 3;
  return { x: base.x + (col - 1) * 0.38, z: base.z + Math.floor(index / 3) * 0.32 };
}

export function floorPercent(x, z) {
  const left = ((x - ROOM.minX) / (ROOM.maxX - ROOM.minX)) * 100;
  const top = ((z - ROOM.minZ) / (ROOM.maxZ - ROOM.minZ)) * 100;
  return { left, top };
}
