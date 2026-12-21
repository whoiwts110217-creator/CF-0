/** Neighboring rooms use the same CC0 desks, chairs, and surfaces as the invoice room. */

import * as THREE from "./vendor/three.module.js";
import { clone as cloneSkeleton } from "./vendor/utils/SkeletonUtils.js";
import { ROOM, ROOM_PITCH } from "./layout.mjs";

export const WINGS = [
  { slot: 1, name: "Quotes" },
  { slot: 2, name: "Payables" },
  { slot: 3, name: "Work Board" },
  { slot: 4, name: "Meetings" },
  { slot: 5, name: "Records" },
  { slot: 6, name: "Break Room" },
  { slot: 7, name: "Owner's Bridge" },
];

export function buildWings(scene, kit, signTexture) {
  const floorMat = kit?.floor?.clone?.() || new THREE.MeshStandardMaterial({ color: 0x8a6844, roughness: 0.55 });
  const wallMat = kit?.wall?.clone?.() || new THREE.MeshStandardMaterial({ color: 0xe7e2d8, roughness: 0.9 });
  const hall = new THREE.Mesh(new THREE.BoxGeometry(8 * ROOM_PITCH, 0.08, 3.2), floorMat);
  hall.position.set(((8 - 1) * ROOM_PITCH) / 2, 0.02, 7.55);
  hall.receiveShadow = true;
  hall.name = "hall-floor";
  scene.add(hall);
  for (const wing of WINGS) {
    const group = new THREE.Group();
    group.name = `wing-${wing.slot}`;
    group.position.x = wing.slot * ROOM_PITCH;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.1, 12.2), floorMat);
    floor.position.set(0, -0.04, 0.2);
    floor.receiveShadow = true;
    const plaster = wallMat;
    const west = wall(0.16, ROOM.height, 12.2, plaster, -7.6, 0);
    const east = wall(0.16, ROOM.height, 12.2, plaster, 7.6, 0);
    const north = wall(15.2, ROOM.height, 0.16, plaster, 0, -5.8);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(6.4, 1.45, 0.05),
      new THREE.MeshStandardMaterial({
        color: 0xd7e7f6, roughness: 0.05, metalness: 0.05, transparent: true, opacity: 0.38,
        emissive: 0xb7d4f2, emissiveIntensity: 0.35,
      }),
    );
    glass.position.set(0, 1.75, -5.7);
    glass.name = "window-glass";
    group.add(floor, west, east, north, glass);
    const spots = [[-3.3, -1.5], [0.2, -1.5], [-3.3, 1.3], [0.2, 1.3]];
    spots.forEach(([x, z], index) => {
      if (kit?.desk) {
        const desk = cloneSkeleton(kit.desk);
        desk.position.set(x, 0, z);
        group.add(desk);
        if (kit.chair) {
          const chair = cloneSkeleton(kit.chair);
          chair.position.set(x, 0, z + 0.78);
          chair.rotation.y = Math.PI;
          group.add(chair);
        }
      }
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.38, 0.03),
        new THREE.MeshStandardMaterial({ color: 0x17324a, emissive: 0x1d4e89, emissiveIntensity: 0.65, roughness: 0.35 }),
      );
      screen.position.set(x, 1.05, z - 0.28);
      screen.name = `wing-screen-${wing.slot}-${index}`;
      group.add(screen);
    });
    if (kit?.bookcase) {
      const shelf = cloneSkeleton(kit.bookcase);
      shelf.position.set(0, 0, -4.4);
      group.add(shelf);
    }
    const southL = wall(1.3, ROOM.height, 0.16, plaster, -7.35, 6);
    const southR = wall(1.3, ROOM.height, 0.16, plaster, 7.35, 6);
    const lintel = wall(13.4, 0.42, 0.16, plaster, 0, 6);
    lintel.position.y = 2.94;
    group.add(southL, southR, lintel);
    const plant = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), new THREE.MeshStandardMaterial({ color: 0x2f6b3c, roughness: 0.8 }));
    plant.position.set(2.4, 0.28, -3.4);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.12, 10), new THREE.MeshStandardMaterial({ color: 0xb5523a, roughness: 0.7 }));
    pot.position.set(2.4, 0.06, -3.4);
    const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.28), new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.5 }));
    fixture.position.set(0, 3.02, 0);
    const glow = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.02, 0.16),
      new THREE.MeshStandardMaterial({ color: 0xfff1d2, emissive: 0xffe1b0, emissiveIntensity: 0.9, roughness: 0.4 }),
    );
    glow.position.set(0, 2.98, 0);
    const lamp = new THREE.PointLight(0xffe1b8, 14, 14, 2);
    lamp.position.set(0, 2.8, 0);
    lamp.name = "ceiling-light";
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 0.38),
      new THREE.MeshBasicMaterial({ map: signTexture(wing.name) }),
    );
    sign.position.set(0, 2.45, 5.9);
    group.add(plant, pot, fixture, glow, lamp, sign);
    scene.add(group);
  }
}

function wall(w, h, d, material, x, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, h / 2, z);
  mesh.receiveShadow = true;
  return mesh;
}
