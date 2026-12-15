# Credits

Every file under `assets/` is stored in this folder. The page does not request a model, texture, HDRI, or sound from a CDN.

The glTF files are already small, so they are not Draco or KTX2 compressed. `vendor/loaders/GLTFLoader.js` can take those extensions if a later asset needs them. The decoder binaries are not vendored until then.

## Characters

Quaternius, Ultimate Animated Character Pack. CC0 1.0.

https://quaternius.com/packs/ultimatedanimatedcharacter

The glTF copies used here are the ones published for the Ghostname work dashboard, which credits the same pack:

- `assets/characters/Suit_Female.glb`
- `assets/characters/Suit_Male.glb`
- `assets/characters/Worker_Male.glb`

Clips in the files include Idle, Walk, Walk_Carry, and SitDown. Sit and type play SitDown and hold the last frame. Carry plays Walk_Carry. Drink and talk start from Idle, then this page adds a short arm or head motion on the rig. The pack does not include separate type, drink, or talk clips.

The converted Skin material arrived almost black. This page sets a skin color on that material so faces stay readable. Shirt, hair, and suit materials are unchanged.

## Furniture

Quaternius, Ultimate Furniture Pack. CC0 1.0.

https://quaternius.com/packs/ultimatefurniture.html

The glTF files are poly.pizza’s conversion of that pack, also CC0:

https://poly.pizza/bundle/Furniture-Pack-pgvx8Zkq8v

- `assets/furniture/Desk.glb`
- `assets/furniture/OfficeChair.glb`
- `assets/furniture/Bookcase_Books.glb`

Wood parts of the desk and bookcase use the plank texture below. Chair cloth and metal stay the colors in the file.

## HDRI

Poly Haven, Unfinished Office, by Sergej Majboroda. CC0.

https://polyhaven.com/a/unfinished_office

- `assets/hdri/unfinished_office_1k.hdr` (1k HDR)

It lights reflections. The sky color still follows the office clock.

## Textures

Poly Haven. CC0. 1k JPG diffuse, normal, and roughness.

- Wood floor: https://polyhaven.com/a/wood_floor — `assets/textures/wood_floor_diff.jpg`, `wood_floor_nor.jpg`, `wood_floor_rough.jpg`
- Brown planks: https://polyhaven.com/a/brown_planks_03 — `assets/textures/planks_diff.jpg`, `planks_nor.jpg`, `planks_rough.jpg`
- Plastered wall: https://polyhaven.com/a/plastered_wall — `assets/textures/plaster_diff.jpg`, `plaster_nor.jpg`, `plaster_rough.jpg`

## Office hum

`assets/audio/office-hum.wav` is an original 8 second loop made for this page: quiet noise plus a soft hum, with a short fade so it can repeat. It is dedicated CC0 1.0. A downloaded field recording was not used. The Office hum checkbox is what starts it. The page does not play it on its own.

## three.js

MIT. See `ASSET_LICENSES.md`. Loaders added for this round: `vendor/loaders/GLTFLoader.js`, `vendor/loaders/RGBELoader.js`, `vendor/utils/SkeletonUtils.js`, `vendor/utils/BufferGeometryUtils.js`, from three.js r170.
