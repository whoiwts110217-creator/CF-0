/** Office scene. CC0 meshes and maps live under assets/. Three.js is vendored under vendor/. */

import * as THREE from "./vendor/three.module.js";
import { OrbitControls } from "./vendor/OrbitControls.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";
import { EffectComposer } from "./vendor/post/EffectComposer.js";
import { RenderPass } from "./vendor/post/RenderPass.js";
import { UnrealBloomPass } from "./vendor/post/UnrealBloomPass.js";
import { OutputPass } from "./vendor/post/OutputPass.js";
import { SSAOPass } from "./vendor/post/SSAOPass.js";
import { clone as cloneSkeleton } from "./vendor/utils/SkeletonUtils.js";
import { findBones, loadOfficeAssets } from "./cast.mjs";
import { buildWings } from "./wings.mjs";
import { ROOM_PITCH } from "./layout.mjs";
import { DESKS, ROOM, STATIONS, placedStation } from "./layout.mjs";

let activeCast = [];

const SHIRTS = [0x2f5d50, 0x8c4a3a, 0x31456e, 0x6e5830, 0x3e5a34, 0x6a3a52, 0x2f555c, 0x74562e, 0x3d4a38, 0x5a4032];
const SKIN = [0xf0c7a4, 0xd9a47a, 0xc68642, 0x8d5524, 0xf1d0b5, 0xe0ac69, 0x6b3a22, 0xc49a6c, 0x9a6436, 0xf3d2b8];
const HAIR = [0x2a211c, 0x4a3428, 0x1c1a19, 0x6b4a32, 0x3a2a24, 0x241816, 0x5a4030, 0x1a1a1a, 0x3d2b22, 0x2c241e];

export async function mountOffice(canvas, { quality = "high", reducedMotion = false, layout = null } = {}) {
  const cinematic = quality === "cinematic";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== "low", alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cinematic ? 1.5 : quality === "high" ? 1.25 : 1));
  renderer.setSize(canvas.clientWidth || 800, canvas.clientHeight || 600, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb7d4f2);
  const camera = new THREE.PerspectiveCamera(68, 1, 0.08, 180);
  camera.position.set(3.35, 2.02, 8.05);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const kit = await loadOfficeAssets().catch(() => null);
  activeCast = kit?.characters || [];
  if (kit?.hdr) {
    kit.hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(kit.hdr).texture;
    kit.hdr.dispose();
  } else {
    const env = new RoomEnvironment();
    scene.environment = pmrem.fromScene(env, 0.04).texture;
    env.dispose();
  }
  document.body.dataset.cast = activeCast.length ? "gltf" : "capsule";

  const hemi = new THREE.HemisphereLight(0xd6e6f8, 0x8a7a68, 0.62);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.5);
  sun.castShadow = true;
  const map = quality === "low" ? 1024 : 2048;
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
  buildRoom(shell, true, filingPapers, kit);
  scene.add(shell);
  buildHallway(scene, 100);
  buildWings(scene, kit, name => textTexture(name, "", 512, 128, "#241c16", "#f6f1e7"));

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0.55, 1.0, -0.35);
  controls.maxDistance = 22;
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
  let ssaoState = "off";
  if (quality !== "low") {
    const bloom = cinematic ? 0.2 : 0.14;
    let ssao = null;
    if (cinematic) {
      const probe = probeSsao(renderer, scene, camera);
      ssaoState = probe.ok ? "on" : "rejected";
      if (probe.ok) {
        ssao = new SSAOPass(scene, camera, canvas.clientWidth || 800, canvas.clientHeight || 600);
        ssao.kernelRadius = 10;
        ssao.minDistance = 0.002;
        ssao.maxDistance = 0.18;
      }
    }
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    if (ssao) composer.addPass(ssao);
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), bloom, 0.35, 0.86));
    composer.addPass(new OutputPass());
  }
  document.body.dataset.ssao = ssaoState;
  document.body.dataset.quality = quality;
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

  const movables = [];
  scene.traverse(obj => {
    if (obj.userData?.movable && obj.userData.layoutId) movables.push(obj);
  });
  applyFurniture(movables, layout);
  let moveMode = false;
  let grabbed = null;
  const dragOffset = new THREE.Vector3();
  const floorPoint = new THREE.Vector3();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let drawerOpen = 0;
  let drawerTarget = 0;
  let onEnter = null;
  let announced = 0;
  const toolProps = new Map();
  let toolOn = false;
  const gun = makeGun();
  camera.add(gun);
  gun.visible = false;

  function floorAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray.intersectPlane(floorPlane, floorPoint) ? floorPoint : null;
  }

  function pickMovable(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(movables, true);
    for (const hit of hits) {
      let obj = hit.object;
      while (obj) {
        if (obj.userData?.movable && obj.userData.layoutId) return obj;
        obj = obj.parent;
      }
    }
    return null;
  }

  function layoutOf(obj) {
    return { id: obj.userData.layoutId, x: obj.position.x, z: obj.position.z, rot: obj.rotation.y };
  }

  function placeProp(prop) {
    const existing = toolProps.get(prop.id);
    if (existing) scene.remove(existing);
    const mesh = propMesh(prop.kind);
    mesh.position.set(prop.x || 0, 0, prop.z || 0);
    mesh.rotation.y = prop.rot || 0;
    mesh.userData.movable = true;
    mesh.userData.layoutId = prop.id;
    mesh.userData.propId = prop.id;
    mesh.userData.link = prop.link || "";
    mesh.name = `prop-${prop.id}`;
    scene.add(mesh);
    toolProps.set(prop.id, mesh);
    if (!movables.includes(mesh)) movables.push(mesh);
    return prop.id;
  }

  function markGrab(obj) {
    const world = new THREE.Vector3();
    obj.getWorldPosition(world);
    ring.position.set(world.x, 0.04, world.z);
  }

  function frame(now) {
    if (!running) return;
    resize();
    if (walk) {
      stepWalk();
      if (camera.position.z < 6.2) {
        const slot = Math.max(0, Math.min(7, Math.round(camera.position.x / ROOM_PITCH)));
        if (slot !== announced) {
          announced = slot;
          onEnter?.(slot);
        }
      }
    } else controls.update();
    drawerOpen += (drawerTarget - drawerOpen) * 0.08;
    const cabinet = scene.getObjectByName("station-filing");
    for (const drawer of cabinet?.userData.drawers || []) {
      drawer.position.z = drawer.userData.baseZ + drawerOpen * 0.34;
    }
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
          obj.material.color.setHex(0xffffff);
          obj.material.emissive.setHex(0xffffff);
          obj.material.emissiveIntensity = 0.08;
          obj.material.opacity = 0.94;
          paintExterior(obj.material, light);
        }
      });
      renderer.toneMappingExposure = calm ? 1 : (cinematic ? light.exposure * 1.05 : light.exposure);
      if ("environmentIntensity" in scene) scene.environmentIntensity = calm ? 0.28 : 0.4 + light.sunIntensity * 0.18;
    },
    setClock(text) { paintClock(clockLabel, text); },
    setShelf(count) {
      const shown = Math.max(0, Math.min(filingPapers.length, Number(count) || 0));
      filingPapers.forEach((paper, index) => { paper.visible = index < shown; });
    },
    setAgents(list, activeRoom) {
      const shown = new Set(list.map(agent => agent.id));
      for (const [id, person] of [...people]) {
        if (shown.has(id)) continue;
        scene.remove(person);
        people.delete(id);
      }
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
        const spot = placedStation(agent.station, agent.index % 10, layout);
        person.userData.target.set(spot.x + origin, 0, spot.z);
        person.userData.pose = agent.pose || "idle";
        person.userData.station = agent.station;
        person.userData.index = agent.index || 0;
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
    focusHall() {
      controls.target.set(16, 1.35, 7.3);
      camera.position.set(2.4, 2.2, 10.5);
      controls.update();
    },
    focusRoom(slot) {
      roomX = slot * ROOM_PITCH;
      controls.target.set(roomX + 0.55, 1.0, -0.35);
      if (!walk) camera.position.set(roomX + 3.35, 2.02, 8.05);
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
    report() { return { quality, ssao: ssaoState, cast: activeCast.length ? "gltf" : "capsule" }; },
    setMove(on) {
      moveMode = Boolean(on);
      if (!moveMode) {
        grabbed = null;
        controls.enabled = !walk;
      }
    },
    grabPointer(event, phase) {
      if (!moveMode) return false;
      if (phase === "down") {
        grabbed = pickMovable(event.clientX, event.clientY);
        if (!grabbed) return false;
        const floor = floorAt(event.clientX, event.clientY);
        if (floor) {
          const local = shell.worldToLocal(floor.clone());
          dragOffset.set(grabbed.position.x - local.x, 0, grabbed.position.z - local.z);
        }
        controls.enabled = false;
        ring.visible = true;
        markGrab(grabbed);
        return true;
      }
      if (phase === "move" && grabbed && event.buttons) {
        const floor = floorAt(event.clientX, event.clientY);
        if (!floor) return true;
        const local = shell.worldToLocal(floor.clone());
        const nextX = THREE.MathUtils.clamp(local.x + dragOffset.x, ROOM.minX + 0.4, ROOM.maxX - 0.4);
        const nextZ = THREE.MathUtils.clamp(local.z + dragOffset.z, ROOM.minZ + 0.4, ROOM.maxZ - 0.4);
        const dx = nextX - grabbed.position.x;
        const dz = nextZ - grabbed.position.z;
        grabbed.position.x = nextX;
        grabbed.position.z = nextZ;
        if (grabbed.userData.link) {
          for (const other of toolProps.values()) {
            if (other !== grabbed && other.userData.link === grabbed.userData.link) {
              other.position.x += dx;
              other.position.z += dz;
            }
          }
        }
        markGrab(grabbed);
        return true;
      }
      if (phase === "up" && grabbed) {
        controls.enabled = !walk;
        return layoutOf(grabbed);
      }
      return false;
    },
    rotateGrabbed() {
      if (!grabbed) return null;
      grabbed.rotation.y += Math.PI / 12;
      return layoutOf(grabbed);
    },
    openDrawers() { drawerTarget = drawerTarget > 0.5 ? 0 : 1; },
    setEnter(fn) { onEnter = fn; },
    setAgenda(text) { paintBoard(text); },
    setTool(on) { toolOn = Boolean(on); gun.visible = toolOn; },
    spawnProp(prop) { return placeProp(prop); },
    clearProps() {
      for (const mesh of toolProps.values()) scene.remove(mesh);
      toolProps.clear();
    },
    loadProps(list) {
      for (const mesh of toolProps.values()) scene.remove(mesh);
      toolProps.clear();
      for (const prop of list || []) placeProp(prop);
    },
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
  if (person.userData.mixer) {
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
    playClip(person, pose);
    placeLabel(person);
    const last = person.userData.last || now;
    person.userData.last = now;
    person.userData.mixer.update(Math.min(0.05, Math.max(0, now - last) / 1000));
    layerPose(person, pose, now);
    return;
  }
  const dx = target.x - person.position.x;
  const dz = target.z - person.position.z;
  const dist = Math.hypot(dx, dz);
  person.userData.walking = dist > 0.08;
  placeLabel(person);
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
    door.position.set(i * ROOM_PITCH - 5.2, 1.08, 6.12);
    door.userData.station = "door";
    door.userData.roomSlot = i;
    door.name = `door-${i}`;
    door.castShadow = false;
    scene.add(door);
  }
}

function buildRoom(scene, detailed = true, filingPapers = [], kit = null) {
  for (const pos of [[-3.2, 2.95, -1.2], [3.2, 2.95, -1.2], [0, 2.95, 2.4]]) {
    const light = new THREE.PointLight(0xffe1b8, 12, 11, 2);
    light.position.set(pos[0], pos[1], pos[2]);
    scene.add(light);
  }
  const plaster = kit?.wall || mat(0xd7d0c4, { roughness: 0.92 });
  const trim = mat(0xefeae2, { roughness: 0.8 });
  const wood = kit?.floor || mat(0x8a6844, { map: woodTexture(), roughness: 0.72 });
  const walnut = kit?.planks || mat(0x5c3d2b, { roughness: 0.62 });
  const metal = mat(0xd5dbe2, { metalness: 0.72, roughness: 0.32 });
  const dark = mat(0x2c3138, { roughness: 0.5, metalness: 0.2 });
  const plant = mat(0x2f6b3c, { roughness: 0.8 });
  const pot = mat(0xb5523a, { roughness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.94,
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

  DESKS.forEach((desk, index) => addDesk(scene, desk, index, walnut, dark, metal, plant, pot, detailed, kit));
  addCopier(scene, metal, dark);
  addTrash(scene, metal);
  addFridge(scene, metal);
  addMicrowave(scene, metal, dark);
  addFiling(scene, walnut, filingPapers);
  if (kit?.bookcase) addBookcase(scene, kit.bookcase);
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

function paintExterior(material, light) {
  if (!material.map) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    material.map = texture;
    material.emissiveMap = texture;
    material.userData.sky = canvas;
  }
  const canvas = material.userData.sky;
  if (!canvas) return;
  const g = canvas.getContext("2d");
  const sky = `#${(light.sky >>> 0).toString(16).padStart(6, "0").slice(-6)}`;
  const glow = `#${(light.window >>> 0).toString(16).padStart(6, "0").slice(-6)}`;
  const wash = g.createLinearGradient(0, 0, 0, canvas.height);
  wash.addColorStop(0, sky);
  wash.addColorStop(0.58, glow);
  wash.addColorStop(0.58, "#314033");
  wash.addColorStop(1, "#1d2824");
  g.fillStyle = wash;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = light.sunIntensity > 0.35 ? "#ffe7a8" : "#d5deea";
  g.beginPath();
  g.arc(48 + ((light.azimuth || 0) % 4) * 40, light.elevation > 0.25 ? 34 : 68, 12, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#243028";
  for (const [x, h, w] of [[8, 46, 34], [58, 62, 22], [96, 40, 48], [160, 70, 18], [196, 48, 40]]) {
    g.fillRect(x, 128 - h, w, h);
  }
  material.map.needsUpdate = true;
  if (material.emissiveMap) material.emissiveMap.needsUpdate = true;
}

function addSolidWalls(scene, plaster) {
  const southL = box(1.3, ROOM.height, 0.16, plaster);
  southL.position.set(-7.35, ROOM.height / 2, 6);
  const southR = box(1.3, ROOM.height, 0.16, plaster);
  southR.position.set(7.35, ROOM.height / 2, 6);
  const lintel = box(13.4, 0.42, 0.16, plaster);
  lintel.position.set(0, 2.94, 6);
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

function addDesk(scene, desk, index, walnut, dark, metal, plant, pot, detailed = true, kit = null) {
  const group = new THREE.Group();
  group.position.set(desk.x, 0, desk.z);
  group.name = `desk-${index}`;
  group.userData.movable = true;
  group.userData.layoutId = `desk-${index}`;
  if (kit?.desk) {
    const model = cloneSkeleton(kit.desk);
    group.add(model);
    if (kit.chair) {
      const chair = cloneSkeleton(kit.chair);
      chair.position.set(0, 0, 0.78);
      chair.rotation.y = Math.PI;
      group.add(chair);
    }
  }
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
  if (!kit?.desk) group.add(top, leg(-0.64, -0.28), leg(0.64, -0.28), leg(-0.64, 0.28), leg(0.64, 0.28));
  group.add(bezel, screen, neck, keys);
  if (kit?.desk) {
    scene.add(group);
    return;
  }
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
  group.userData.movable = true;
  group.userData.layoutId = "copier";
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
  group.userData.movable = true;
  group.userData.layoutId = "trash";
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
  group.userData.movable = true;
  group.userData.layoutId = "fridge";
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
  group.userData.movable = true;
  group.userData.layoutId = "microwave";
  const counter = box(0.7, 0.9, 0.6, mat(0xcfc6b8, { roughness: 0.7 }));
  counter.position.y = 0.45;
  const oven = box(0.52, 0.32, 0.4, metal);
  oven.position.y = 1.06;
  const door = box(0.28, 0.22, 0.02, dark);
  door.position.set(-0.08, 1.06, 0.21);
  group.add(counter, oven, door);
  scene.add(group);
}

function addFiling(scene, wood, filingPapers) {
  const group = new THREE.Group();
  group.position.set(STATIONS.filing.x, 0, STATIONS.filing.z);
  group.name = "station-filing";
  group.userData.station = "filing";
  group.userData.movable = true;
  group.userData.layoutId = "filing";
  const body = box(0.62, 1.2, 0.5, wood);
  body.position.set(0, 0.6, -0.08);
  body.castShadow = true;
  group.add(body);
  const drawers = [];
  const names = ["Master Records", "Working Documents", "Daily"];
  for (let i = 0; i < 3; i += 1) {
    const drawer = new THREE.Group();
    drawer.userData.baseZ = 0.18;
    drawer.position.set(0, 0.28 + i * 0.34, drawer.userData.baseZ);
    const front = box(0.54, 0.28, 0.05, wood);
    const label = labelPlane(names[i]);
    label.position.set(0, 0, 0.03);
    const folder = box(0.34, 0.16, 0.22, mat(i === 0 ? 0xf4efe4 : i === 1 ? 0xf2d7a2 : 0xd7e4f4, { roughness: 0.8 }));
    folder.position.set(0, 0.02, -0.16);
    const folderLabel = labelPlane(names[i], 256, 64);
    folderLabel.position.set(0, 0.1, -0.04);
    drawer.add(front, label, folder, folderLabel);
    group.add(drawer);
    drawers.push(drawer);
    const paper = box(0.32, 0.015, 0.22, mat(0xf4efe4, { roughness: 0.8 }));
    paper.position.set(0, 1.22 + i * 0.02, 0.02);
    paper.visible = false;
    paper.castShadow = true;
    group.add(paper);
    filingPapers.push(paper);
  }
  group.userData.drawers = drawers;
  scene.add(group);
}

function addBookcase(scene, template) {
  const group = new THREE.Group();
  group.name = "prop-bookcase";
  group.userData.movable = true;
  group.userData.layoutId = "bookcase";
  group.position.set(6.35, 0, -2.35);
  group.rotation.y = -Math.PI / 2;
  group.add(cloneSkeleton(template));
  scene.add(group);
}

function labelPlane(text, w = 256, h = 64) {
  const texture = textTexture(text, "", w, h, "#241c16", "#f7f1e4");
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.1), new THREE.MeshBasicMaterial({ map: texture }));
  return plane;
}

function addWhiteboard(scene, trim, dark) {
  const board = box(2.4, 1.15, 0.04, new THREE.MeshBasicMaterial({ map: textTexture("Today", "", 512, 256, "#241c16", "#f7f4ee") }));
  board.name = "whiteboard-face";
  agendaBoard = board;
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
  if (activeCast.length) return makeCast(agent);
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

function makeCast(agent) {
  const source = activeCast[agent.index % activeCast.length];
  const group = new THREE.Group();
  group.userData.agentId = agent.id;
  group.userData.target = new THREE.Vector3();
  const model = cloneSkeleton(source.scene);
  group.add(model);
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of source.animations || []) actions[clip.name] = mixer.clipAction(clip, model);
  group.userData.mixer = mixer;
  group.userData.actions = actions;
  group.userData.bones = findBones(model);
  const label = makeSprite(agent.name.replace(/^Invoice Desk /, ""), "Working");
  label.position.y = 1.86;
  group.add(label);
  group.userData.label = label;
  return group;
}

const CLIP_FOR = { walk: "Walk", carry: "Walk_Carry", sit: "SitDown", type: "SitDown", drink: "Idle", talk: "Idle", idle: "Idle" };
const swingQ = new THREE.Quaternion();
const swingE = new THREE.Euler();

function playClip(person, pose) {
  const name = CLIP_FOR[pose] || "Idle";
  if (person.userData.clipName === name) return;
  const actions = person.userData.actions || {};
  const next = actions[name] || actions.Idle;
  if (!next) return;
  const prev = person.userData.current;
  if (prev && prev !== next) prev.fadeOut(0.18);
  if (name === "SitDown") {
    next.setLoop(THREE.LoopOnce, 1);
    next.clampWhenFinished = true;
  } else {
    next.setLoop(THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = false;
  }
  next.reset().fadeIn(0.18).play();
  person.userData.current = next;
  person.userData.clipName = name;
}

function layerPose(person, pose, now) {
  const bones = person.userData.bones || {};
  const swing = Math.sin(now * 0.01);
  if (pose === "type" && bones.armL && bones.armR) {
    swingE.set(0.18 * swing, 0, 0);
    swingQ.setFromEuler(swingE);
    bones.armL.quaternion.multiply(swingQ);
    swingE.set(-0.18 * swing, 0, 0);
    swingQ.setFromEuler(swingE);
    bones.armR.quaternion.multiply(swingQ);
  } else if (pose === "drink" && bones.armR) {
    swingE.set(-1.05, 0.2, 0.35);
    swingQ.setFromEuler(swingE);
    bones.armR.quaternion.multiply(swingQ);
  } else if (pose === "talk" && bones.head) {
    swingE.set(0.12 * swing, 0.18 * swing, 0);
    swingQ.setFromEuler(swingE);
    bones.head.quaternion.multiply(swingQ);
  }
}

function probeSsao(renderer, scene, camera) {
  const gl = renderer.getContext();
  const size = new THREE.Vector2();
  renderer.getSize(size);
  try {
    renderer.setSize(64, 64, false);
    renderer.render(scene, camera);
    const plain = new Uint8Array(4);
    gl.readPixels(32, 20, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, plain);
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const ssao = new SSAOPass(scene, camera, 64, 64);
    ssao.kernelRadius = 8;
    composer.addPass(ssao);
    composer.addPass(new OutputPass());
    composer.setSize(64, 64);
    composer.render();
    const shaded = new Uint8Array(4);
    gl.readPixels(32, 20, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, shaded);
    composer.dispose();
    ssao.dispose?.();
    const lum = px => px[0] + px[1] + px[2];
    return { ok: lum(plain) > 24 && lum(shaded) > lum(plain) * 0.12 };
  } catch {
    return { ok: false };
  } finally {
    renderer.setSize(Math.max(1, size.x), Math.max(1, size.y), false);
  }
}

function applyFurniture(movables, layout) {
  if (!layout || typeof layout !== "object") return;
  for (const obj of movables) {
    const pose = layout[obj.userData.layoutId];
    if (!pose) continue;
    const x = Number(pose.x);
    const z = Number(pose.z);
    const rot = Number(pose.rot);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    obj.position.x = THREE.MathUtils.clamp(x, ROOM.minX + 0.3, ROOM.maxX - 0.3);
    obj.position.z = THREE.MathUtils.clamp(z, ROOM.minZ + 0.3, ROOM.maxZ - 0.3);
    if (Number.isFinite(rot)) obj.rotation.y = rot;
  }
}

function placeLabel(person) {
  const label = person.userData.label;
  if (!label) return;
  const spread = person.userData.station === "whiteboard" ? 0.62 : 0.08;
  label.position.x = ((person.userData.index || 0) % 5 - 2) * spread;
  label.position.y = 1.86;
}

let agendaBoard = null;

function paintBoard(text) {
  const board = agendaBoard;
  if (!board?.material?.map) return;
  const canvas = board.material.map.image;
  const g = canvas.getContext("2d");
  g.fillStyle = "#f7f4ee";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#241c16";
  g.font = "600 42px sans-serif";
  g.textAlign = "center";
  String(text || "").split("\n").forEach((line, i) => g.fillText(line, canvas.width / 2, 80 + i * 56));
  board.material.map.needsUpdate = true;
}

function makeGun() {
  const group = new THREE.Group();
  group.position.set(0.28, -0.06, -0.95);
  group.scale.setScalar(2.8);
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.08, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x2a3138, metalness: 0.4, roughness: 0.45 }),
  );
  const grip = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.12, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x1f6b4a, roughness: 0.6 }),
  );
  grip.position.set(0, -0.08, 0.06);
  group.add(body, grip);
  return group;
}

function propMesh(kind) {
  const group = new THREE.Group();
  if (kind === "plant") {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.1, 10), new THREE.MeshStandardMaterial({ color: 0xb5523a, roughness: 0.7 }));
    pot.position.y = 0.05;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), new THREE.MeshStandardMaterial({ color: 0x2f6b3c, roughness: 0.8 }));
    leaf.position.y = 0.22;
    group.add(pot, leaf);
  } else if (kind === "lamp") {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 8), new THREE.MeshStandardMaterial({ color: 0x222, metalness: 0.6, roughness: 0.4 }));
    stem.position.y = 0.28;
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0xfff1d2, emissive: 0xffe1b0, emissiveIntensity: 0.9 }));
    shade.position.y = 0.6;
    group.add(stem, shade);
  } else if (kind === "papers") {
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.01, 0.2), new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.8 }));
    sheet.position.y = 0.01;
    group.add(sheet);
  } else {
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.4, 20), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.35 }));
    mug.position.y = 0.2;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 8, 14), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.35 }));
    handle.position.set(0.18, 0.14, 0);
    handle.rotation.y = Math.PI / 2;
    group.add(handle);
    group.add(mug);
  }
  group.traverse(mesh => { if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; } });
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
