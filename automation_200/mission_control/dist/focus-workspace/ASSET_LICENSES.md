# Asset licenses

The office geometry, textures, and characters are original procedural meshes in `world.mjs`. They are not taken from Unpacking or from any commercial game.

## three.js r170 (npm 0.170.0)

- Files: `vendor/three.module.js`, `vendor/OrbitControls.js`, `vendor/RoomEnvironment.js`, and the bloom passes under `vendor/post/` and `vendor/shaders/`
- License: MIT. Copyright 2010-2024 three.js authors. See `vendor/THREE_LICENSE`.
- The only local change in the two example files is the import path: `three` was rewritten to `./three.module.js` so the page can load them without an import map or a CDN.
- `RoomEnvironment.js` keeps its upstream comment pointing at the model-viewer environment scene. The file shipped here is the copy distributed with three.js under the MIT license above.

No runtime request is made to a CDN. The page does not embed an API key.
