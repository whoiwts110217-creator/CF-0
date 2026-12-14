/** Procedural office. Meshes are original. Three.js is vendored under vendor/. */

import * as THREE from "./vendor/three.module.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";
import { EffectComposer } from "./vendor/post/EffectComposer.js";
import { RenderPass } from "./vendor/post/RenderPass.js";
import { UnrealBloomPass } from "./vendor/post/UnrealBloomPass.js";
import { OutputPass } from "./vendor/post/OutputPass.js";
import { SSAOPass } from "./vendor/post/SSAOPass.js";
import { ROOM_PITCH } from "./layout.mjs";
import { DESKS, ROOM, STATIONS, stationPosition } from "./layout.mjs";

const SHIRTS = [0x2f5d50, 0x8c4a3a, 0x31456e, 0x6e5830, 0x3e5a34, 0x6a3a52, 0x2f555c, 0x74562e, 0x3d4a38, 0x5a4032];
const SKIN = [0xf0c7a4, 0xd9a47a, 0xc68642, 0x8d5524, 0xf1d0b5, 0xe0ac69, 0x6b3a22, 0xc49a6c, 0x9a6436, 0xf3d2b8];
const HAIR = [0x2a211c, 0x4a3428, 0x1c1a19, 0x6b4a32, 0x3a2a24, 0x241816, 0x5a4030, 0x1a1a1a, 0x3d2b22, 0x2c241e];

export async function mountOffice(canvas, { quality = "high", reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === "high", alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "high" ? 1.5 : 1));
  renderer.setSize(canvas.clientWidth || 800, canvas.clientHeight || 600, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb7d4f2);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.08, 180);
  camera.position.set(4.8, 3.15, 4.55);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = new RoomEnvironment();
  scene.environment = pmrem.fromScene(env, 0.04).texture;
  env.dispose();

  const hemi = new THREE.HemisphereLight(0xd6e6f8, 0x8a7a68, 0.62);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.5);
  sun.castShadow = true;
  const map = quality === "high" ? 2048 : 1024;
  sun.shadow.mapSize.set(map, map);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 40;
  sun.shadow.camera.left = -14;
  sun.shadow.camera.right = 14;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);

  const shell = new THREE.Group();
  shell.name = "room-shell-0";
  const filingPapers = [];
  buildRoom(shell, true, filingPapers);
  scene.add(shell);
  buildHallway(scene, 100);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(-0.4, 1.05, -0.6);
  controls.enableDamping = !reducedMotion;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 2.2;
  controls.maxDistance = 16;
  controls.update();

  const clockLabel = makeWallClock(shell);
  const people = new Map();
  const pickables = [];
  scene.traverse(obj => {
    if (obj.userData?.station) pickables.push(obj);
  });
  let roomX = 0;
  let composer = null;
  if (quality === "high") {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    // SSAOPass is vendored, but its ambient-occlusion multiply went fully black
    // on the software GL used here, so the live high path stays bloom plus soft shadows.
    void SSAOPass;
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.4, 0.82));
    composer.addPass(new OutputPass());
  }
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.55, 40),
    new THREE.MeshBasicMaterial({ color: 0xf2c14e, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.035;
  ring.visible = false;
  scene.add(ring);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let walk = false;
  let yaw = 0.4;
  let pitch = -0.12;
  const keys = new Set();
  let running = true;
  let calm = false;
  const onHide = () => {
    if (document.hidden) renderer.setAnimationLoop(null);
    else renderer.setAnimationLoop(frame);
  };
  document.addEventListener("visibilitychange", onHide);

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer?.setSize(w, h);
  }
  resize();

  function frame(now) {
    if (!running) return;
    resize();
    if (walk) stepWalk();
    else controls.update();
    for (const person of people.values()) stepPerson(person, now);
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(frame);

  function onKey(event, down) {
    if (down) keys.add(event.code);
    else keys.delete(event.code);
  }

  return {
    frame,
    resize,
    setLighting(light, calmMode) {
      calm = Boolean(calmMode);
      scene.background.setHex(light.sky);
      hemi.color.setHex(light.hemiSky);
      hemi.groundColor.setHex(light.hemiGround);
      hemi.intensity = calm ? 0.7 : 0.55 + light.sunIntensity * 0.08;
      sun.color.setHex(light.sun);
      sun.intensity = calm ? 1.2 : light.sunIntensity;
      const elev = Math.max(0.15, light.elevation);
      sun.position.set(roomX + Math.cos(light.azimuth) * 14, 2 + elev * 12, Math.sin(light.azimuth) * 8);
      sun.target.position.set(roomX, 0.8, 0);
      const interior = calm ? Math.min(light.interior, 0.35) : light.interior;
      scene.traverse(obj => {
        if (obj.isPointLight) obj.intensity = 8 + interior * 46;
        if (obj.name === "window-glass" && obj.material?.emissive) {
          obj.material.color.setHex(light.window);
          obj.material.emissive.setHex(light.window);
          obj.material.emissiveIntensity = 0.15 + interior * 0.25;
        }
      });
      renderer.toneMappingExposure = calm ? 1 : light.exposure;
    },
    setClock(text) { paintClock(clockLabel, text); },
    setShelf(count) {
      const shown = Math.max(0, Math.min(filingPapers.length, Number(count) || 0));
      filingPapers.forEach((paper, index) => { paper.visible = index < shown; });
    },
    setAgents(list, activeRoom) {
      const shown = new Set(list.map(agent => agent.id));
      for (const [id, person] of people) if (!shown.has(id)) person.visible = false;
      for (const agent of list) {
        let person = people.get(agent.id);
        if (!person) {
          person = makePerson(agent);
          scene.add(person);
          people.set(agent.id, person);
          pickables.push(person);
        }
        const slot = roomSlot(agent.roomId);
        const origin = slot * ROOM_PITCH;
        const show = agent.roomId === (activeRoom || "room-001") && agent.lifecycle !== "stopped" && (agent.onDuty || agent.status === "Interrupted");
        const wasVisible = person.visible;
        person.visible = show;
        const spot = stationPosition(agent.station, agent.index % 10);
        person.userData.target.set(spot.x + origin, 0, spot.z);
        person.userData.pose = agent.pose || "idle";
        person.userData.station = agent.station;
        if (!person.userData.placed || (show && !wasVisible) || reducedMotion) {
          person.position.copy(person.userData.target);
          person.userData.placed = true;
        }
        person.userData.walking = person.position.distanceTo(person.userData.target) > 0.2;
        if (person.userData.task !== agent.task || person.userData.status !== agent.status) {
          person.userData.task = agent.task;
          person.userData.status = agent.status;
          paintLabel(person.userData.label, agent.name.split(" ").slice(-1)[0], agent.status);
          const shell = scene.getObjectByName("room-shell-0");
          const screen = shell?.getObjectByName(`screen-${agent.index % 10}`);
          if (screen) paintScreen(screen.material.map, agent.name.split(" ").slice(-1)[0], agent.task);
        }
      }
    },
    focusRoom(slot) {
      roomX = slot * ROOM_PITCH;
      shell.position.x = roomX;
      controls.target.set(roomX - 0.4, 1.05, -0.6);
      if (!walk) camera.position.set(roomX + 4.8, 3.15, 4.55);
      sun.shadow.camera.left = -14;
      sun.shadow.camera.right = 14;
      sun.shadow.camera.updateProjectionMatrix();
      controls.update();
    },
    highlight(station) {
      const pos = STATIONS[station];
      ring.visible = Boolean(pos);
      if (pos) ring.position.set(pos.x, 0.035, pos.z);
    },
    stationAt(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, true);
      for (const hit of hits) {
        let obj = hit.object;
        while (obj) {
          if (obj.userData.station === "door") return { door: obj.userData.roomSlot };
          if (obj.userData.station) return obj.userData.station;
          if (obj.userData.agentId) return { agentId: obj.userData.agentId };
          obj = obj.parent;
        }
      }
      return null;
    },
    screenshot() {
      renderer.render(scene, camera);
      return canvas.toDataURL("image/jpeg", 0.72);
    },
    setWalk(next) {
      walk = next;
      controls.enabled = !walk;
      if (walk) {
        const dir = new THREE.Vector3();
        camera.getWorldDirection(dir);
        yaw = Math.atan2(dir.x, dir.z);
        pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.8, 0.8));
      }
    },
    look(dx, dy) {
      if (!walk) return;
      yaw -= dx * 0.0022;
      pitch = THREE.MathUtils.clamp(pitch - dy * 0.0022, -0.9, 0.9);
    },
    key(event, down) { onKey(event, down); },
    nearest(max = 1.8) {
      let best = null;
      for (const [name, pos] of Object.entries(STATIONS)) {
        const d = Math.hypot(camera.position.x - pos.x, camera.position.z - pos.z);
        if (d <= max && (!best || d < best.d)) best = { name, d, label: pos.label };
      }
      return best;
    },
    cameraPosition() { return camera.position; },
    dispose() {
      running = false;
      document.removeEventListener("visibilitychange", onHide);
      renderer.setAnimationLoop(null);
      controls.dispose();
      renderer.dispose();
      pmrem.dispose();
    },
  };

  function stepWalk() {
    const speed = keys.has("ShiftLeft") ? 0.08 : 0.045;
    const forward = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const strafe = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    camera.position.x += Math.sin(yaw) * forward * speed + Math.cos(yaw) * strafe * speed;
    camera.position.z += Math.cos(yaw) * forward * speed - Math.sin(yaw) * strafe * speed;
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, ROOM.minX + 0.4, 99 * ROOM_PITCH + ROOM.maxX - 0.4);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, ROOM.minZ + 0.4, 9.2);
    camera.position.y = 1.65;
    camera.lookAt(
      camera.position.x + Math.sin(yaw) * Math.cos(pitch),
      camera.position.y + Math.sin(pitch),
      camera.position.z + Math.cos(yaw) * Math.cos(pitch),
    );
  }
}

function stepPerson(person, now) {
  if (!person.visible) return;
  const target = person.userData.target;
  const dx = target.x - person.position.x;
  const dz = target.z - person.position.z;
  const dist = Math.hypot(dx, dz);
  person.userData.walking = dist > 0.08;
  if (dist > 0.02) {
    person.position.x += dx * 0.06;
    person.position.z += dz * 0.06;
    person.rotation.y = Math.atan2(dx, dz);
  }
  const pose = person.userData.walking ? "walk" : (person.userData.pose || "idle");
  const swing = Math.sin(now * 0.01);
  const arms = person.userData.limbs;
  if (pose === "walk") {
    arms.armL.rotation.x = swing * 0.7;
    arms.armR.rotation.x = -swing * 0.7;
    arms.legL.rotation.x = -swing * 0.85;
    arms.legR.rotation.x = swing * 0.85;
    person.position.y = Math.abs(Math.sin(now * 0.02)) * 0.04;
  } else if (pose === "type") {
    arms.armL.rotation.x = 0.9 + swing * 0.15;
    arms.armR.rotation.x = 0.85 - swing * 0.15;
    arms.legL.rotation.x = -1.15;
    arms.legR.rotation.x = -1.15;
    person.position.y = -0.1;
  } else if (pose === "drink") {
    arms.armL.rotation.x = 0.3;
    arms.armR.rotation.x = -1.5;
    arms.legL.rotation.x = 0;
    arms.legR.rotation.x = 0;
    person.position.y = 0;
  } else if (pose === "talk") {
    arms.armL.rotation.x = 0.2 + swing * 0.35;
    arms.armR.rotation.x = -0.4;
    arms.legL.rotation.x = 0;
    arms.legR.rotation.x = 0;
    person.position.y = 0;
  } else if (pose === "carry") {
    arms.armL.rotation.x = -0.8;
    arms.armR.rotation.x = -0.8;
    arms.legL.rotation.x = swing * 0.3;
    arms.legR.rotation.x = -swing * 0.3;
    person.position.y = 0;
  } else {
    arms.armL.rotation.x = swing * 0.05;
    arms.armR.rotation.x = -swing * 0.05;
    arms.legL.rotation.x = 0;
    arms.legR.rotation.x = 0;
    person.position.y = 0;
  }
}

function roomSlot(roomId) {
  const n = Number(String(roomId || "room-001").replace(/\D/g, ""));
  return Number.isFinite(n) ? Math.max(0, n - 1) : 0;
}

function buildHallway(scene, count) {
  const floorMat = mat(0x6a5e52, { roughness: 0.84 });
  const span = (count - 1) * ROOM_PITCH + 18;
  const floor = box(span, 0.06, 3.4, floorMat);
  floor.position.set(((count - 1) * ROOM_PITCH) / 2, 0.03, 7.7);
  floor.receiveShadow = true;
  scene.add(floor);
  for (let i = 0; i < count; i += 1) {
    const door = box(1.1, 2.15, 0.1, mat(0x4e3428, { roughness: 0.55 }));
    door.position.set(i * ROOM_PITCH, 1.08, 6.2);
    door.userData.station = "door";
    door.userData.roomSlot = i;
    door.name = `door-${i}`;
    door.castShadow = false;
    scene.add(door);
  }
}

function buildRoom(scene, detailed = true, filingPapers = []) {
  for (const pos of [[-3.2, 2.95, -1.2], [3.2, 2.95, -1.2], [0, 2.95, 2.4]]) {
    const light = new THREE.PointLight(0xffe1b8, 12, 11, 2);
    light.position.set(pos[0], pos[1], pos[2]);
    scene.add(light);
  }
  const plaster = mat(0xd7d0c4, { roughness: 0.92 });
  const trim = mat(0xefeae2, { roughness: 0.8 });
  const wood = mat(0x8a6844, { map: woodTexture(), roughness: 0.72 });
  const walnut = mat(0x5c3d2b, { roughness: 0.62 });
  const metal = mat(0xd5dbe2, { metalness: 0.72, roughness: 0.32 });
  const dark = mat(0x2c3138, { roughness: 0.5, metalness: 0.2 });
  const plant = mat(0x2f6b3c, { roughness: 0.8 });
  const pot = mat(0xb5523a, { roughness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xd5e8f8, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.22,
    emissive: 0xd5e8f8, emissiveIntensity: 0.2,
  });

  const floor = box(16.2, 0.12, 12.2, wood);
  floor.position.y = -0.06;
  floor.receiveShadow = true;
  scene.add(floor);
  const ceiling = box(16.2, 0.08, 12.2, trim);
  ceiling.position.y = ROOM.height;
  scene.add(ceiling);

  addSolidWalls(scene, plaster);
  addNorthWindows(scene, plaster, glassMat);
  const rug = box(5.2, 0.02, 2.6, mat(0x7a4038, { roughness: 0.9 }));
  rug.position.set(0, 0.01, -0.4);
  rug.receiveShadow = true;
  rug.userData.decorative = true;
  scene.add(rug);

  DESKS.forEach((desk, index) => addDesk(scene, desk, index, walnut, dark, metal, plant, pot, detailed));
  addCopier(scene, metal, dark);
  addTrash(scene, metal);
  addFridge(scene, metal);
  addMicrowave(scene, metal, dark);
  addFiling(scene, metal, filingPapers);
  addWhiteboard(scene, trim, dark);
  addInbox(scene, walnut);
  addFeedback(scene, walnut);
  addPhone(scene, dark);
  if (!detailed) return;
  for (const spot of [[-6.4, -4.6], [6.2, 2.2], [-2.2, 3.6]]) addPlant(scene, spot[0], spot[1], plant, pot);
  [[-3.2, -1.2], [3.2, -1.2], [0, 2.4]].forEach(pos => {
    const fixture = box(0.7, 0.05, 0.35, trim);
    fixture.position.set(pos[0], 3.05, pos[1]);
    const glow = box(0.5, 0.02, 0.18, new THREE.MeshStandardMaterial({ color: 0xfff1d2, emissive: 0xffe1b0, emissiveIntensity: 0.8, roughness: 0.4 }));
    glow.position.set(pos[0], 3.01, pos[1]);
    scene.add(fixture, glow);
  });
}

function addSolidWalls(scene, plaster) {
  const southL = box(7.2, ROOM.height, 0.16, plaster);
  southL.position.set(-4.4, ROOM.height / 2, 6);
  const southR = box(7.2, ROOM.height, 0.16, plaster);
  southR.position.set(4.4, ROOM.height / 2, 6);
  const lintel = box(1.6, 0.95, 0.16, plaster);
  lintel.position.set(0, 2.67, 6);
  const west = box(0.16, ROOM.height, 12.2, plaster);
  west.position.set(-8, ROOM.height / 2, 0);
  const east = box(0.16, ROOM.height, 12.2, plaster);
  east.position.set(8, ROOM.height / 2, 0);
  scene.add(southL, southR, lintel, west, east);
}

function addNorthWindows(scene, plaster, glassMat) {
  const openings = [[-6.6, -4.2], [-3.2, -0.8], [0.8, 3.2], [4.2, 6.6]];
  const piers = [[-8, -6.6], [-4.2, -3.2], [-0.8, 0.8], [3.2, 4.2], [6.6, 8]];
  const sill = box(16, 0.95, 0.16, plaster);
  sill.position.set(0, 0.475, -6);
  const header = box(16, 0.8, 0.16, plaster);
  header.position.set(0, 2.75, -6);
  scene.add(sill, header);
  for (const [a, b] of piers) {
    const pier = box(b - a, 1.4, 0.16, plaster);
    pier.position.set((a + b) / 2, 1.65, -6);
    scene.add(pier);
  }
  const glass = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 0.02), glassMat);
  glass.position.set(0, 1.65, -6.02);
  glass.name = "window-glass";
  scene.add(glass);
  void openings;
}

function addDesk(scene, desk, index, walnut, dark, metal, plant, pot, detailed = true) {
  const group = new THREE.Group();
  group.position.set(desk.x, 0, desk.z);
  const top = box(1.46, 0.06, 0.72, walnut);
  top.position.y = 0.74;
  top.castShadow = true;
  const leg = (x, z) => {
    const mesh = box(0.06, 0.74, 0.06, dark);
    mesh.position.set(x, 0.37, z);
    return mesh;
  };
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x17324a, emissive: 0x1d4e89, emissiveIntensity: 0.7, roughness: 0.35 });
  const bezel = box(0.74, 0.5, 0.03, dark);
  bezel.position.set(0, 1.12, -0.3);
  const screen = box(0.66, 0.4, 0.035, screenMat);
  screen.position.set(0, 1.12, -0.27);
  screen.name = `screen-${index}`;
  screen.material.map = textTexture(`${index + 1}`, "…", 512, 320, "#d7ecff", "#12324a");
  screen.material.emissiveMap = screen.material.map;
  const neck = box(0.06, 0.16, 0.06, dark);
  neck.position.set(0, 0.88, -0.28);
  const keys = box(0.46, 0.025, 0.16, dark);
  keys.position.set(0, 0.785, 0.08);
  group.add(top, leg(-0.64, -0.28), leg(0.64, -0.28), leg(-0.64, 0.28), leg(0.64, 0.28), bezel, screen, neck, keys);
  const chair = new THREE.Group();
  chair.position.set(0, 0, 0.78);
  const seat = box(0.46, 0.06, 0.46, mat(0x3e4650, { roughness: 0.7 }));
  seat.position.y = 0.48;
  const back = box(0.46, 0.42, 0.05, mat(0x3e4650, { roughness: 0.7 }));
  back.position.set(0, 0.74, 0.2);
  chair.add(seat, back);
  for (const [x, z] of [[-0.18, -0.16], [0.18, -0.16], [-0.18, 0.16], [0.18, 0.16]]) {
    const chairLeg = box(0.04, 0.46, 0.04, dark);
    chairLeg.position.set(x, 0.23, z);
    chair.add(chairLeg);
  }
  group.add(chair);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.08, 16), mat(0xf4f1ea, { roughness: 0.4 }));
  mug.position.set(0.52, 0.81, 0.12);
  mug.castShadow = true;
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.04, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xfff4dc, emissive: 0xffb45a, emissiveIntensity: 0.9, roughness: 0.35 }),
  );
  lamp.position.set(-0.48, 0.92, -0.05);
  if (detailed) group.add(mug, lamp);
  if (detailed && index % 2 === 0) {
    const foliage = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), plant);
    foliage.position.set(-0.52, 0.9, 0.1);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.06, 10), pot);
    cup.position.set(-0.52, 0.8, 0.1);
    foliage.userData.decorative = true;
    group.add(foliage, cup);
  }
  scene.add(group);
  void metal;
}

function addCopier(scene, metal, dark) {
  const group = new THREE.Group();
  group.name = "station-copier";
  group.userData.station = "copier";
  group.position.set(STATIONS.copier.x, 0, STATIONS.copier.z);
  const body = box(0.78, 0.72, 0.62, metal);
  body.position.y = 0.5;
  body.castShadow = true;
  const lid = box(0.7, 0.06, 0.5, dark);
  lid.position.y = 0.89;
  const tray = box(0.5, 0.04, 0.32, mat(0xf7f7f4, { roughness: 0.6 }));
  tray.position.set(0, 0.78, 0.42);
  const lamp = box(0.08, 0.04, 0.04, new THREE.MeshStandardMaterial({ color: 0x9be7a4, emissive: 0x3ddc68, emissiveIntensity: 0.8 }));
  lamp.position.set(0.24, 0.7, 0.32);
  group.add(body, lid, tray, lamp);
  scene.add(group);
}

function addTrash(scene, metal) {
  const group = new THREE.Group();
  group.name = "station-trash";
  group.userData.station = "trash";
  group.position.set(STATIONS.trash.x, 0, STATIONS.trash.z);
  const can = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.52, 20), metal);
  can.position.y = 0.26;
  can.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.015, 8, 24), mat(0x22262b, { metalness: 0.6, roughness: 0.4 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.52;
  group.add(can, rim);
  scene.add(group);
}

function addFridge(scene, metal) {
  const group = new THREE.Group();
  group.position.set(STATIONS.fridge.x, 0, STATIONS.fridge.z);
  group.name = "station-fridge";
  group.userData.station = "fridge";
  const body = box(0.7, 1.7, 0.66, metal);
  body.position.y = 0.85;
  body.castShadow = true;
  const handle = box(0.04, 0.7, 0.04, mat(0x222, { metalness: 0.8, roughness: 0.3 }));
  handle.position.set(-0.3, 1.05, 0.34);
  group.add(body, handle);
  scene.add(group);
}

function addMicrowave(scene, metal, dark) {
  const group = new THREE.Group();
  group.position.set(STATIONS.microwave.x, 0, STATIONS.microwave.z);
  group.name = "station-microwave";
  group.userData.station = "microwave";
  const counter = box(0.7, 0.9, 0.6, mat(0xcfc6b8, { roughness: 0.7 }));
  counter.position.y = 0.45;
  const oven = box(0.52, 0.32, 0.4, metal);
  oven.position.y = 1.06;
  const door = box(0.28, 0.22, 0.02, dark);
  door.position.set(-0.08, 1.06, 0.21);
  group.add(counter, oven, door);
  scene.add(group);
}

function addFiling(scene, metal, filingPapers) {
  const group = new THREE.Group();
  group.position.set(STATIONS.filing.x, 0, STATIONS.filing.z);
  group.name = "station-filing";
  group.userData.station = "filing";
  const body = box(0.55, 1.15, 0.6, metal);
  body.position.y = 0.58;
  body.castShadow = true;
  group.add(body);
  for (let i = 0; i < 3; i += 1) {
    const pull = box(0.28, 0.03, 0.02, mat(0x222, { metalness: 0.7, roughness: 0.3 }));
    pull.position.set(0, 0.28 + i * 0.32, 0.31);
    group.add(pull);
    const paper = box(0.32, 0.015, 0.22, mat(0xf4efe4, { roughness: 0.8 }));
    paper.position.set(0, 1.18 + i * 0.02, 0.02);
    paper.visible = false;
    paper.castShadow = true;
    group.add(paper);
    filingPapers.push(paper);
  }
  scene.add(group);
}

function addWhiteboard(scene, trim, dark) {
  const board = box(2.4, 1.15, 0.04, trim);
  board.position.set(-7.9, 1.6, -0.2);
  const frame = box(2.52, 1.26, 0.03, dark);
  frame.position.set(-7.92, 1.6, -0.2);
  const group = new THREE.Group();
  group.name = "station-whiteboard";
  group.userData.station = "whiteboard";
  group.add(frame, board);
  scene.add(group);
}

function addInbox(scene, walnut) {
  const group = new THREE.Group();
  group.position.set(STATIONS.inbox.x, 0, STATIONS.inbox.z);
  group.name = "station-inbox";
  group.userData.station = "inbox";
  const table = box(1.1, 0.72, 0.6, walnut);
  table.position.y = 0.36;
  const tray = box(0.42, 0.06, 0.3, mat(0xded6c8, { roughness: 0.6 }));
  tray.position.set(0, 0.75, 0);
  group.add(table, tray);
  scene.add(group);
}

function addFeedback(scene, walnut) {
  const group = new THREE.Group();
  group.position.set(STATIONS.feedback.x, 0, STATIONS.feedback.z);
  group.name = "station-feedback";
  group.userData.station = "feedback";
  const post = box(0.28, 1.05, 0.28, walnut);
  post.position.y = 0.52;
  const slot = box(0.16, 0.08, 0.04, new THREE.MeshStandardMaterial({ color: 0xf2c14e, emissive: 0xf2c14e, emissiveIntensity: 0.7 }));
  slot.position.set(0, 0.95, 0.14);
  group.add(post, slot);
  scene.add(group);
}

function addPhone(scene, dark) {
  const group = new THREE.Group();
  group.position.set(STATIONS.phone.x, 0, STATIONS.phone.z);
  group.name = "station-phone";
  group.userData.station = "phone";
  const desk = box(0.7, 0.74, 0.5, mat(0x6b5344, { roughness: 0.6 }));
  desk.position.y = 0.37;
  const handset = box(0.16, 0.04, 0.05, dark);
  handset.position.set(0, 0.76, 0);
  group.add(desk, handset);
  scene.add(group);
}

function addPlant(scene, x, z, plant, potMat) {
  const foliage = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), plant);
  foliage.position.set(x, 0.62, z);
  foliage.castShadow = true;
  foliage.userData.decorative = true;
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.18, 12), potMat);
  pot.position.set(x, 0.18, z);
  scene.add(foliage, pot);
}

function makePerson(agent) {
  const shirt = SHIRTS[agent.index % SHIRTS.length];
  const skin = SKIN[agent.index % SKIN.length];
  const hair = HAIR[agent.index % HAIR.length];
  const group = new THREE.Group();
  group.userData.agentId = agent.id;
  group.userData.target = new THREE.Vector3();
  const cloth = mat(shirt, { roughness: 0.72 });
  const skinMat = mat(skin, { roughness: 0.55 });
  const pants = mat(0x2a3038, { roughness: 0.8 });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), skinMat);
  head.position.y = 1.55;
  head.castShadow = true;
  const eyeMat = mat(0x1c1915, { roughness: 0.25 });
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), eyeMat);
  eyeL.position.set(-0.045, 1.57, 0.11);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.045;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(hair, { roughness: 0.7 }));
  cap.position.y = 1.57;
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.32, 6, 12), cloth);
  torso.position.y = 1.18;
  torso.castShadow = true;
  const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.26, 4, 8), cloth);
  armL.position.set(-0.24, 1.18, 0);
  const armR = armL.clone();
  armR.position.x = 0.24;
  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.32, 4, 8), pants);
  legL.position.set(-0.08, 0.55, 0);
  const legR = legL.clone();
  legR.position.x = 0.08;
  const label = makeSprite(agent.name.replace(/^Invoice Desk /, ""), "Working");
  label.position.y = 1.92;
  group.add(head, eyeL, eyeR, cap, torso, armL, armR, legL, legR, label);
  group.userData.limbs = { armL, armR, legL, legR };
  group.userData.label = label;
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.26, 18),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.02;
  group.add(blob);
  return group;
}

function makeSprite(name, status) {
  const texture = textTexture(name, status, 512, 160, "#f6f1e7", "rgba(28,22,16,0.78)");
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.86, 0.24, 1);
  sprite.userData.texture = texture;
  return sprite;
}

function paintLabel(sprite, name, status) {
  const texture = sprite.userData.texture;
  drawLabel(texture.image, name, status, "#f6f1e7", "rgba(28,22,16,0.78)");
  texture.needsUpdate = true;
}

function paintScreen(texture, name, task) {
  if (!texture) return;
  drawLabel(texture.image, name, String(task || "").slice(0, 42), "#d7ecff", "#12324a");
  texture.needsUpdate = true;
}

function paintClock(mesh, text) {
  const texture = mesh.material.map;
  const canvas = texture.image;
  const g = canvas.getContext("2d");
  g.fillStyle = "#1c1915";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#f3e6c8";
  g.font = "700 72px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text || "--:--", canvas.width / 2, canvas.height / 2);
  texture.needsUpdate = true;
}

function makeWallClock(scene) {
  const texture = textTexture("09:41", "", 256, 128, "#f3e6c8", "#1c1915");
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.42),
    new THREE.MeshBasicMaterial({ map: texture }),
  );
  panel.position.set(-7.88, 2.45, 1.6);
  panel.rotation.y = Math.PI / 2;
  scene.add(panel);
  return panel;
}

function textTexture(title, subtitle, w, h, fg, bg) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  drawLabel(canvas, title, subtitle, fg, bg);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function drawLabel(canvas, title, subtitle, fg, bg) {
  const g = canvas.getContext("2d");
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = bg;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = fg;
  g.textAlign = "center";
  g.font = `600 ${Math.floor(canvas.height * 0.28)}px sans-serif`;
  g.fillText(String(title || ""), canvas.width / 2, canvas.height * 0.42);
  g.font = `500 ${Math.floor(canvas.height * 0.2)}px sans-serif`;
  g.fillText(String(subtitle || ""), canvas.width / 2, canvas.height * 0.74);
}

function woodTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const g = canvas.getContext("2d");
  g.fillStyle = "#8d6a43";
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 28; i += 1) {
    g.strokeStyle = `rgba(70, 40, 18, ${0.08 + (i % 5) * 0.03})`;
    g.lineWidth = 2;
    g.beginPath();
    const y = 8 + i * 18;
    g.moveTo(0, y);
    g.bezierCurveTo(140, y + 8, 300, y - 6, 512, y + 3);
    g.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...extra });
}

function box(w, h, d, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
