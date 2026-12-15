/** Seven neighboring rooms along the hall. Original boxes, not a copied game set. */

import * as THREE from "./vendor/three.module.js";
import { ROOM, ROOM_PITCH } from "./layout.mjs";

export const WINGS = [
  { slot: 1, name: "Quotes", floor: 0xc5d4c0, accent: 0x2f6b3a },
  { slot: 2, name: "Payables", floor: 0xd4d7e4, accent: 0x31456e },
  { slot: 3, name: "Work Board", floor: 0xe4dcc8, accent: 0x6e5830 },
  { slot: 4, name: "Meetings", floor: 0xe6e2da, accent: 0x4e3428 },
  { slot: 5, name: "Records", floor: 0xd8d0c2, accent: 0x5c3d2b },
  { slot: 6, name: "Break Room", floor: 0xe6d4c4, accent: 0x8c4a3a },
  { slot: 7, name: "Owner's Bridge", floor: 0xd5dae6, accent: 0x1f3a5f },
];

export function buildWings(scene, signTexture) {
  for (const wing of WINGS) {
    const group = new THREE.Group();
    group.name = `wing-${wing.slot}`;
    group.position.x = wing.slot * ROOM_PITCH;
    const floorMat = new THREE.MeshStandardMaterial({ color: wing.floor, roughness: 0.42, metalness: 0.08 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe7e2d8, roughness: 0.9 });
    const floor = box(15.2, 0.1, 11.4, floorMat);
    floor.position.y = -0.05;
    floor.receiveShadow = true;
    const west = box(0.16, ROOM.height, 11.4, wallMat);
    west.position.set(-7.6, ROOM.height / 2, 0);
    const east = box(0.16, ROOM.height, 11.4, wallMat);
    east.position.set(7.6, ROOM.height / 2, 0);
    const north = box(15.2, ROOM.height, 0.16, wallMat);
    north.position.set(0, ROOM.height / 2, -5.7);
    const glass = box(4.2, 1.3, 0.06, new THREE.MeshStandardMaterial({
      color: 0xd5e8f8, roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.35,
      emissive: 0x9ec4ea, emissiveIntensity: 0.25,
    }));
    glass.position.set(0, 1.7, -5.6);
    glass.name = "window-glass";
    group.add(floor, west, east, north, glass);
    for (let i = 0; i < 4; i += 1) {
      const desk = box(1.3, 0.74, 0.7, new THREE.MeshStandardMaterial({ color: 0x5c3d2b, roughness: 0.6 }));
      desk.position.set(-3.2 + (i % 2) * 3.4, 0.37, i < 2 ? -1.6 : 1.2);
      desk.castShadow = true;
      group.add(desk);
    }
    const feature = featureFor(wing);
    group.add(feature);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 0.36),
      new THREE.MeshBasicMaterial({ map: signTexture(wing.name) }),
    );
    sign.position.set(0, 2.35, 5.55);
    group.add(sign);
    const lamp = new THREE.PointLight(0xffe1b8, 10, 12, 2);
    lamp.position.set(0, 2.8, 0);
    lamp.name = "ceiling-light";
    group.add(lamp);
    scene.add(group);
  }
}

function featureFor(wing) {
  const group = new THREE.Group();
  const accent = new THREE.MeshStandardMaterial({ color: wing.accent, roughness: 0.55 });
  if (wing.slot === 4) {
    const table = box(2.4, 0.74, 1.1, accent);
    table.position.y = 0.37;
    group.add(table);
  } else if (wing.slot === 5) {
    for (const x of [-1.1, 0, 1.1]) {
      const shelf = box(0.9, 1.8, 0.4, accent);
      shelf.position.set(x, 0.9, -4.6);
      group.add(shelf);
    }
  } else if (wing.slot === 6) {
    const counter = box(2.2, 0.9, 0.6, accent);
    counter.position.set(0, 0.45, -4.4);
    group.add(counter);
  } else if (wing.slot === 7) {
    const desk = box(2.2, 0.76, 0.9, accent);
    desk.position.y = 0.38;
    group.add(desk);
  } else {
    const board = box(2.2, 1.1, 0.06, accent);
    board.position.set(0, 1.6, -5.3);
    group.add(board);
  }
  return group;
}

function box(w, h, d, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
