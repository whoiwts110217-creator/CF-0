# Measuring frame rate on a real GPU

The numbers in `LEDGER.md` were taken in headless Chromium with SwiftShader, which is a software renderer. On that machine the new office sat at about 1 FPS with one room, 10 clothed characters, and the wood and plaster maps. That is not a desktop GPU result. Use this page on a machine with a real GPU before treating a number as the office’s speed.

## What to open

From the repository root:

```text
python -m http.server 8000 --bind 127.0.0.1 --directory automation_200/mission_control/dist
```

Open `http://127.0.0.1:8000/focus-workspace/` in Chrome or Edge. Do not use `file://`.

Confirm the browser is not on a software renderer. In Chrome, visit `chrome://gpu` and check that WebGL is hardware accelerated. If the FPS button later reports about 1 FPS and the picture is still the full room, you are probably still on SwiftShader.

## The on-screen counter

Press **FPS** in the top bar. The card at the upper left shows:

- frames in the last second
- the quality tier (low, high, or cinematic)
- whether SSAO is off, on, or rejected
- `gltf` when the clothed characters loaded, or `capsule` if they did not
- how many agents are in the simulation
- JS heap, when the browser exposes `performance.memory`

Press **FPS** again to hide it. The choice is saved with the other view settings.

## A fair comparison

1. Set quality to **High**. Leave Walk and Move off. Wait a few seconds and read the card.
2. Switch to **Cinematic**. Cinematic runs a one-pixel SSAO probe first. If that probe comes back black, cinematic keeps bloom and soft shadows and the card says `SSAO rejected`. If the probe stays lit, SSAO stays on.
3. Switch to **Low**. Low skips the composer.
4. Scrub the clock to night and back to day. The HDRI stays, and the sky color changes. Read the card again if the rate drops.
5. Turn **Office hum** on only after the rate is written down. Audio should not be part of the GPU number.

Write down the GPU name from `chrome://gpu`, the three rates, and the SSAO line. A single screenshot of the FPS card next to the room is enough evidence.

## What not to compare

- A SwiftShader run against a desktop GPU.
- A run with the browser window in the background. The page pauses its loop when the tab is hidden.
- Heap on a page that has opened all 100 rooms. The detailed meshes are only for the room you are in. Opening every door keeps the other crews in the simulation, which grows JS heap without drawing all 1,000 characters.
