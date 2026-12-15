/** Local CC0 characters, furniture, and PBR maps. Nothing here is fetched at runtime from a CDN. */

import * as THREE from "./vendor/three.module.js";
import { GLTFLoader } from "./vendor/loaders/GLTFLoader.js";
import { RGBELoader } from "./vendor/loaders/RGBELoader.js";

const CHARACTERS = [
  "./assets/characters/Suit_Female.glb",
  "./assets/characters/Suit_Male.glb",
  "./assets/characters/Worker_Male.glb",
];

export async function loadOfficeAssets() {
  const gltf = new GLTFLoader();
  const textures = new THREE.TextureLoader();
  const kit = { characters: [], desk: null, chair: null, bookcase: null, floor: null, wall: null, planks: null, hdr: null };
  const [floor, wall, planks, hdr, desk, chair, bookcase, ...people] = await Promise.all([
    maps(textures, "wood_floor"),
    maps(textures, "plaster"),
    maps(textures, "planks"),
    new RGBELoader().loadAsync("./assets/hdri/unfinished_office_1k.hdr").catch(() => null),
    gltf.loadAsync("./assets/furniture/Desk.glb").catch(() => null),
    gltf.loadAsync("./assets/furniture/OfficeChair.glb").catch(() => null),
    gltf.loadAsync("./assets/furniture/Bookcase_Books.glb").catch(() => null),
    ...CHARACTERS.map(url => gltf.loadAsync(url).catch(() => null)),
  ]);
  kit.floor = floor ? surface(floor, 3.2, 2.4) : null;
  kit.wall = wall ? surface(wall, 1.6, 1) : null;
  kit.planks = planks ? surface(planks, 1, 1) : null;
  kit.hdr = hdr;
  if (desk?.scene) {
    dressWood(desk.scene, kit.planks);
    fitHeight(desk.scene, 0.78);
    kit.desk = desk.scene;
  }
  if (chair?.scene) {
    fitHeight(chair.scene, 0.9);
    kit.chair = chair.scene;
  }
  if (bookcase?.scene) {
    dressWood(bookcase.scene, kit.planks);
    fitHeight(bookcase.scene, 1.7);
    kit.bookcase = bookcase.scene;
  }
  const skinTones = [0xc68642, 0xf0c7a4, 0x8d5524];
  people.forEach((person, index) => {
    if (!person?.scene) return;
    soften(person.scene);
    tintSkin(person.scene, skinTones[index % skinTones.length]);
    fitHeight(person.scene, 1.62);
    kit.characters.push(person);
  });
  return kit;
}

function maps(loader, name) {
  return Promise.all([
    loader.loadAsync(`./assets/textures/${name}_diff.jpg`),
    loader.loadAsync(`./assets/textures/${name}_nor.jpg`),
    loader.loadAsync(`./assets/textures/${name}_rough.jpg`),
  ]).then(([diff, nor, rough]) => ({ diff, nor, rough })).catch(() => null);
}

function surface(maps, rx, ry) {
  const map = repeat(maps.diff, rx, ry, true);
  const normalMap = repeat(maps.nor, rx, ry, false);
  const roughnessMap = repeat(maps.rough, rx, ry, false);
  return new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, roughness: 1, metalness: 0 });
}

function repeat(texture, rx, ry, color) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(rx, ry);
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function dressWood(root, planks) {
  if (!planks) return;
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = list.map(material => {
      const name = String(material.name || "");
      if (!/wood/i.test(name)) {
        material.roughness = /metal/i.test(name) ? 0.4 : 0.72;
        material.metalness = /metal/i.test(name) ? 0.55 : 0.02;
        return material;
      }
      const copy = planks.clone();
      copy.name = name;
      return copy;
    });
    mesh.material = next.length === 1 ? next[0] : next;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
}

function tintSkin(root, hex) {
  const color = new THREE.Color(hex);
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list) {
      if (material.name !== "Skin") continue;
      material.color.copy(color);
      material.roughness = 0.62;
      material.metalness = 0;
    }
  });
}

function soften(root) {
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list) {
      material.roughness = Math.max(material.roughness ?? 0.6, 0.55);
      material.metalness = Math.min(material.metalness ?? 0, 0.05);
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
}

export function fitHeight(root, height) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const scale = height / Math.max(size.y, 1e-4);
  root.scale.multiplyScalar(scale);
  root.updateMatrixWorld(true);
  const grounded = new THREE.Box3().setFromObject(root);
  const center = grounded.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= grounded.min.y;
  return root;
}

export function findBones(root) {
  const bones = {};
  root.traverse(obj => {
    if (!obj.isBone) return;
    const name = obj.name;
    if (name.endsWith("LowerArm.L")) bones.armL = obj;
    else if (name.endsWith("LowerArm.R")) bones.armR = obj;
    else if (name.endsWith("Head")) bones.head = obj;
  });
  return bones;
}
