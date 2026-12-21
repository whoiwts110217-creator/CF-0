# Focus workspace ledger

## Objective

Ship one working Caveman Focus office at `automation_200/mission_control/dist/focus-workspace/`: a static page, one 3D room, the first ten agents, a real 24-hour day, a Hey CF command that moves someone and files a card, a trash can that deletes, a photocopier that copies, a feedback note tied to a spot, and IndexedDB persistence. The long spec stays on the books. Anything not in this page is listed below instead of being dropped quietly.

## Definition of done for this slice

- The page runs from `python -m http.server` and the files are on the Pages copy path (`dist/` is copied to `mission-control/` by `publish-website.yml`).
- A typed command visibly selects an agent and files a result. Trash and copy survive reload.
- Unit tests and a Chromium smoke cover that loop.
- This ledger names the verified commit, the evidence, and the next step.

## Round 6 checklist

Each line is one ask from the round-6 message. Status is split into implemented, tested, and still open. The floor commit is named at the end of this section once it is on the branch.

1. **Every built room at the invoice room’s quality, and a hall between them.**
   - Implemented. Quotes, Payables, Work Board, Meetings, Records, the break room, and Owner’s Bridge clone the same CC0 desk, chair, and bookcase, and they share the wood floor and plaster. Each has a window, a ceiling fixture, a plant, and a sign. The hall floor runs in front of those rooms, and each room has a door. Rooms 9 through 100 stay as doors. Walking into one, or picking it from the list, still loads that room’s crew file. Building a full CC0 interior for all 100 rooms was not done: it would instance the same meshes a hundred times on a software renderer that is already near 1 FPS.
   - Tested. At 10:00, Quote Calculator shows wood floors, black desks, blue chairs, a bookcase, a window, and a ceiling light. The hall shot shows the door openings and the wood floors continuing from room to room.
   - Still open. The other 92 rooms are doors, not furnished rooms. Wing monitors are flat screens, not the invoice room’s labeled monitors.
2. **People visible while they are on duty.**
   - Implemented. The default camera stands in the hall and looks through a wide south opening, so the desks sit in the frame instead of under the lens. Standing spots for the inbox, the door, and the whiteboard are in that view.
   - Tested in headless Chromium at 1440×900. The panel and the picture:
     - 06:35, invoice room: “2 on duty.” Witness and Steward are both in the frame.
     - 10:00, invoice room: “6 on duty.” Keeper, Clerk, Auditor, Archivist, and Guide are in the open. Sentinel is at the right-hand desk, under the crew panel.
     - 14:00, invoice room: “8 on duty.” Seven people are in the open floor. One is at the far right desk, behind the panel.
     - 18:00, invoice room: “2 on duty.” Smith and Runner are both at the copier.
     - 22:00, invoice room: “4 on duty.” Smith, Runner, Witness, and Steward are all in the frame.
     - 10:00, Quote Calculator: “6 on duty.” Four are clearly in the open (Auditor, Clerk, Keeper, Guide). Archivist and Sentinel are at the back desks, partly behind the bookcase and the panel.
   - Still open. The crew panel covers the right edge of a 1440-wide window, so the person at that desk is not fully in the picture. A wider window would show them.
3. **Office life, and a day tour.**
   - Implemented. The day still follows the task library, so arrivals, desk work, the copier, lunch, and the night handoff happen at the times in that plan. Day tour scrubs dawn, morning, the hall, the quote room in the afternoon, the break room in the evening, and the invoice room at night.
   - Tested. At 18:00 Smith and Runner are at the copier on their lunch block. The Day tour button is in the clock bar.
   - Still open. Routes are the library’s stations, not a hand-authored path for every person. The tour hops on a timer. It does not fly the camera on its own between hops.
4. **Windows, lights, and glass.**
   - Implemented. Each north window paints a sky, a sun or a moon, and building silhouettes from the time-of-day colors. Ceiling fixtures stay on. The glass is opaque enough that the painted exterior reads. Shadows are the existing soft shadows.
   - Tested. Dawn windows are pale, 18:00 windows are orange, and 22:00 windows are dark with a light disc.
   - Still open. The exterior is a painting on the glass, not a street you can walk into. Contact shadows are the renderer’s shadow map, not a separate ambient-occlusion pass in the default quality.
5. **Tool gun and a spawned prop.**
   - Implemented. Tool mode parents a gun model to the camera: a dark body and a green grip, in the lower left of the view. Spawn places a mug, plant, lamp, or papers in the foreground. The mug is a cylinder with a handle. Lamp and plant stay disabled until the stats wall unlocks them.
   - Tested. The tool screenshot shows the gun in the lower left and a white mug on the floor in front of the copier. The status line read “Spawned a mug.” Plant and Lamp were disabled at level 1.
   - Still open. The gun and the props are original meshes, not CC0 glTF. There is no group gizmo beyond the link.
6. **XP, a timed planner, and copy-recipe steps.**
   - Implemented. Level is 1 plus one step per three honest focus blocks. The lamp unlocks at level 2 and the plant at level 3, and the buttons disable until then. The Today planner lists the next block inside two hours, with a clock time. Saving a copy recipe appends a step. Running it copies each step’s latest active card, in order.
   - Tested. Three unit tests cover the unlocks, the step order, and a planner line inside two hours. 29 unit tests passed.
   - Still open. Nothing else unlocks. The planner is text, not a clock on the wall.
7. **The phone-width failure on ba4ef95.**
   - Implemented. `browser_smoke.mjs` waits 40 seconds for Chrome’s debug port instead of 20. That file is the learning-lab smoke. It does not load the focus workspace.
   - Tested. On `ba4ef95b3d5e44321ccbfd0ede03bfb19471871a`, pull_request run [49483634614](https://github.com/whoiwts110217-creator/CF-0/actions/runs/49483634614) failed job `source-only-access-tests` at “Test learning lab at phone-width Chromium viewport” after about 20 seconds. The push run of the same workflow on the same commit, [49483627807](https://github.com/whoiwts110217-creator/CF-0/actions/runs/49483627807), succeeded. The failed step is Chrome not writing `DevToolsActivePort` before the wait ended. It is not a focus-workspace assertion. The focus-workspace smoke step was skipped because the learning-lab step failed first.
   - Still open. The longer wait is in this branch. It has not been proven on a GitHub runner until the checks for this commit finish.

## Round 5 checklist

Each line is one ask from the round-5 message. Status is split into implemented, tested, and still open.

1. **A day you can watch, and the dawn crew.**
   - Implemented. At 06:35 the night shift is on duty and the day shift is not. The crew list puts whoever is working first and says how many are on duty. Inbox and door work stands inside the room, where the camera can see it, instead of under the lens. The whiteboard text changes with the hour. Monitors still show the person’s task.
   - Tested. A unit test checks 06:35. In Chromium the panel read “2 on duty” and named Invoice Desk Witness and Steward first. The dawn shot shows those two in the room. At 10:00 the panel read “6 on duty” and the day crew is at the desks. At 22:00 the panel read “4 on duty.”
   - Still open. The routes still come from the task library, so a lot of hours are “at a desk.” The two night people at dawn are at the edge of the default view. Not every hour was screenshotted.
2. **A connected floor.**
   - Implemented. Quotes, Payables, Work Board, Meetings, Records, the break room, and Owner’s Bridge are simple rooms along the hall, with signs. The minimap jumps to the first eight catalog rooms. Walk mode that crosses into one of those rooms loads that crew. The invoice room stays the detailed one.
   - Tested. Clicking Quote Calculator said “Now in Quote Calculator. 10 people… 2 rooms in memory” and showed that room’s desks. Walk mode moved the camera to about x=12.6, inside that second room.
   - Still open. The other rooms are original boxes, not a second copy of the CC0 furniture. Only eight rooms are built out. The other 92 are still doors. Characters appear in the active room.
3. **Light and materials.**
   - Implemented. Wing floors are a bit reflective. Windows on the wings keep a glass color. Ceiling lights are in each wing. The invoice room still uses the HDRI, bloom, and the cinematic SSAO probe from round 4.
   - Tested by the day, dawn, and night screenshots. Night windows go dark. Day shows the wood floor and the crew.
   - Still open. No new character models. Faces are still the low-poly CC0 heads. SSAO was not re-probed this round.
4. **Tool gun.**
   - Implemented. Tool mode shows a small gun on the camera and a palette for a mug, plant, lamp, or papers. Those props can be dragged, rotated with R, duplicated, linked so they move together, deleted, and undone. The list is stored on the office document in IndexedDB.
   - Tested. The button said “Spawned a mug.” The palette is in the tool screenshot.
   - Still open. There is no group gizmo beyond the link. Spawned props are original boxes, not CC0 models.
5. **Smaller spec items and the two defects.**
   - Implemented. Honest focus blocks become a level and XP on the stats wall. Midnight’s summary adds a debrief sentence. The Today panel lists who is on duty and what they are doing. A card can be saved as a copy recipe and run again. Name plates spread out at the whiteboard. The log does not repeat a name that is already at the start of the line.
   - Tested by the unit suite (26 tests) and the browser smoke. The debrief line still contains “Nothing was emailed,” which the old summary test checks.
   - Still open. XP does not unlock rooms or tools. The planner is the current task, not a timed agenda. Copy recipes remember a kind, not a full sequence of steps.

## Round 4 checklist

Each line is one ask from the round-4 message. Status is split into implemented, tested, and still open.

1. **CC0 characters, furniture, HDRI, and textures, vendored locally.**
   - Implemented. Three clothed Quaternius characters, a desk, an office chair, and a bookcase are glTF files under `assets/`. Wood floor, brown planks, and plaster are Poly Haven 1k maps. Lighting reflections use the Poly Haven Unfinished Office 1k HDR. `CREDITS.md` names each file and license. Nothing is loaded from a CDN. The glTF files were small enough to skip Draco and KTX2.
   - Tested in headless Chromium. `document.body.dataset.cast` was `gltf`. The day view shows wood planks, plaster, suited people, and a hard-hat worker instead of the capsule crew. No uncaught exceptions. The existing browser smoke still passed.
   - Still open. These characters are low-poly game models, not scans. The pack’s clips are Idle, Walk, Walk_Carry, and SitDown. Type holds the sit clip and moves the forearms. Drink and talk start from Idle and move an arm or the head. The Skin color in the converted files was almost black, so this page sets a skin tone on that material. Furniture wood uses the plank map. Chair cloth stays the color in the file. A real GPU was not measured. See `PERF.md`.
2. **SSAO behind a probe, and a cinematic tier.**
   - Implemented. Quality is low, high, or cinematic. High is bloom and soft shadows, with SSAO off. Cinematic renders one SSAO frame, reads a pixel, and keeps SSAO only when that pixel stays lit. A black frame rejects SSAO and cinematic continues with bloom.
   - Tested. High reported `SSAO off`. Cinematic reported `SSAO on`, and the picture stayed the office rather than a black frame. On this software renderer the difference is small.
   - Still open. Confirm the same probe on a desktop GPU with the steps in `PERF.md`. N8AO and GTAO were not added. The built-in SSAO pass is the one the probe gates.
3. **Circular timer, auto-continue, office hum, drawers, and grab.**
   - Implemented. A ring shows the running focus or break. Auto-continue, after a block that was not abandoned, starts a 5 minute break, or a 15 minute break every fourth honest block, then a 25 minute focus. Office hum is an original 8 second CC0 loop behind a checkbox. Filing drawers slide and carry the labels Master Records, Working Documents, and Daily. Move mode drags a desk, chair group, cabinet, copier, or the other marked pieces, and R rotates the held one. The pose is saved in the view settings.
   - Tested. The ring read Focus 24:54 during a 25 minute block. A unit test runs a 1 minute focus into a 5 minute break and then a 25 minute focus. A pointer drag reported “Placed desk-7” and the settings blob contained that desk. Filing a card listed it under Master Records and called the drawer open. The hum file is on disk. It was not listened to. People now stand at the saved pose of a desk, the copier, or the cabinet. A unit test checks those three offsets. In Chromium the day crew’s desk dots sat on the saved desk spot (62.5%, 56.5%), and a backup command put Keeper on the saved cabinet spot (22.625%, 41.6667%) instead of the original pin.
   - Still open. The cabinet sits on the east wall, so the open drawers were not in the default screenshot. There is no tool-gun model, only the Move mode. The hum is synthesized, not a field recording.
4. **PERF.md and the FPS overlay.**
   - Implemented. `PERF.md` says how to read `chrome://gpu`, how to compare low, high, and cinematic, and why a SwiftShader number is not a desktop number. The FPS button shows rate, quality, SSAO, cast, agent count, and heap.
   - Tested. The card read `1 FPS`, `high`, `SSAO off`, `gltf`, `10 agents`, `29 MB`, and after the cinematic switch `SSAO on`.
   - Still open. That 1 FPS figure is SwiftShader with the new meshes. A real GPU measurement is not in this ledger yet.

## Round 3 checklist

Each line is one ask from the round-3 message. Status is split into implemented, tested, and still open.

1. **All 100 rooms and 1,000 agents, with FPS and memory.**
   - Implemented. `data/room-001.json` through `data/room-100.json` hold 1,000 agents with 1,000 distinct ids. The page boots room 001. Entering a room fetches that crew and leaves the others running. One room is drawn. The other doors are the hallway.
   - Tested in headless Chromium on SwiftShader, 1440×900, no uncaught exceptions. One room: 10 agents, about 2 FPS, 15 MB JS heap. Twelve rooms: 120 agents, about 2 FPS, 23 MB, status “12 rooms in memory.” All 100 rooms: 1,000 agents, about 2 FPS, 124 MB, status “Now in Owner's Bridge. 10 people… 100 rooms in memory.”
   - Still open. That FPS number is the software renderer. It was already about 2 FPS with one room, so it is not a desktop-GPU measurement. Hidden crews stay in memory once opened; they are not drawn in detail.
2. **HD picture, before and after.**
   - Implemented, and short of photoreal. High quality is environment lighting, ACES, a half-resolution bloom, and PCF soft shadows. Monitors have bezels. Chairs have legs. Poses are typing, drinking, talking, carrying, and walking. SSAO was wired, turned the frame black on this GPU, and is not in the live path. `vendor/post/SSAOPass.js` remains.
   - Tested by looking at the earlier day shot beside the current 10:00 shot. People sit and type, the monitors have frames, and the light is a bit warmer. It is the same stylized office.
   - Still open for that round: no clothed cast. Round 4 replaced the crew and gates SSAO on the cinematic tier.
3. **Grab and place.**
   - Implemented. A card is draggable. Dropping it on File, on the 3D cabinet, or on a desk stores `folder` and `placed` on the card and leaves the card body alone. E beside the cabinet files the selected card into Master Records.
   - Tested. A drop on File listed “Draft invoice INV-2026-12-14-room-001 · placed on file-zone” under Master Records. Rays on the canvas then filed that same card under Master Records (the cabinet) and under Working Documents (a desk). A unit test checks that the invoice body survives filing.
   - Still open. There is no tool-gun, no group, and no link. Furniture does not move.
4. **Filing cabinet.**
   - Implemented. The room has a three-drawer cabinet. The inbox panel lists drawers (Master Records, Working Documents) and the station each card was placed on. A paper stack appears on the cabinet when a card’s station is the cabinet.
   - Tested. After the File drop, the panel read “Master Records · 1” and the status line named that invoice. Rays that hit the cabinet geometry filed the same card under Master Records.
   - Still open. Drawers do not animate. The paper stack is a count, not a labeled folder.
5. **Breaks, streaks, and the stats wall.**
   - Implemented. 5 minute and 15 minute breaks use the focus timer with `mode: "break"`. A break cannot count as an honest block and cannot extend a streak. A streak is consecutive local days that contain an honest focus block (at least 60 seconds, not cancelled, not a break). The stats wall shows current streak, best streak, honest blocks, and a bar of cards per day.
   - Tested. In the browser, “5 minute break” produced “Break running. 0s of 300s” and the wall stayed at streak 0. A second break was refused while that one was open. A real 1 minute focus, waited out, moved the wall to “Current streak: 1 day(s). Best streak: 1. Honest focus blocks: 1.” “15 minute break” then read “Break running. 0s of 900s.” Unit tests cover a break that adds nothing, a two-day streak, and a gap that clears the current streak and keeps the best.
   - Still open. No circular timer, no auto-continue, no ambient audio.

## Round 2 checklist

Each line is the owner’s round-2 ask, then whether it is done, and whether a browser session showed it.

1. **Real records.** Done and browser-tested. Invoice lines edit to a real total (qty 2 × 40 = 80, other lines left unpriced, not emailed). The quote form computed material 20, 2 stock units, markup total 23, and “next bar in 8.” A vendor bill “Steel supplier” for 80 showed unpaid 80 and status FLOAT GAP. The board has BACKLOG / NEXT / NOW / DONE, and the day moves cards (the midnight summary reported DONE 390 and NOW 6).
2. **2026 HD visuals and first-person walk.** Partly done. Orbit and Walk both work. Walk was browser-tested: the button said “Walk mode. WASD moves…”, the view dropped to eye height, and the camera moved from 4.80,4.55 to 4.67,4.42 while W was held. Chairs have legs, monitors have bezels, people sit at desks, and rooms other than the one you are in drop plants and lamps (level of detail). Bloom stays a mild pass. This is still a stylized office, not a photoreal 2026 scene.
3. **Meetings and the end-of-day summary.** Done and browser-tested. Meeting steps file agenda lines and “Action:” board cards. After 60× crossed midnight, the page showed “Daily summary 2026-12-14” with invoice, quote total 23, payables, board counts, and meeting action counts. It said nothing was emailed.
4. **Rooms.** Done for four working rooms at the time of this check. The list read “4 loaded / 100”. Quote Calculator swapped the crew and the camera. Vendor Payables, which had no crew file yet, stayed unloaded and said so. Round 3 replaced those name-only doors with crew files. See the round-3 checklist.
5. **Argue-loop feedback.** Done and browser-tested. Saving “The lamp is too bright” produced a proposal that does not edit the program. Pushing back with “Make it warmer, not just dimmer” replaced the proposal. Accept stored that revision and said the page source was not changed.
6. **Self-growth.** Done and browser-tested. “Who is on duty” three times queued a shortcut proposal. Approve left “1 local shortcut(s) approved. The program was not changed.”

## Current verified checkpoint

Round 5 is the connected floor, the dawn crew, and the tool gun. Verified commit: `9ae300c`.

Round 4 evidence below was taken on the tree that became `6a5695a`.

Commit: `6a5695a` (CC0 crew, cinematic SSAO, focus ring, furniture grab). Round 3 cabinet and streak: `d3ef19a`. 100 room files: `88278b3`.

This round, checked in headless Chromium on SwiftShader:

- The clothed glTF crew replaced the capsule people. Wood floor, plaster, desks, and chairs are the vendored CC0 files. Cast dataset read `gltf`.
- High quality left SSAO off. Cinematic ran the probe and kept SSAO on without a black frame.
- The focus ring counted down a 25 minute block. Auto-continue is covered by a unit test. Move mode placed desk-7 and stored it. Filing still lists the drawer.
- The FPS card read about 1 FPS and 29 MB for one room of 10 people. That rate is the software renderer.
- Unit tests: 24 passed, including auto-continue, cinematic settings, and the vendored asset files. Browser smoke passed.
- No uncaught page exceptions in the round-4 session.

This round, checked in headless Chromium on SwiftShader:

- 100 room files, 1,000 unique agent ids. Opening every room left “100 rooms in memory” and 1,000 agents. JS heap about 15 MB / 23 MB / 124 MB at 10 / 120 / 1,000 agents. Idle rate about 2 FPS at each of those counts.
- File drop stored the draft invoice under Master Records and kept a placement. Canvas hits reached the cabinet and a desk.
- A waited-out 1 minute focus set the streak to 1. A 5 minute break read 0s of 300s and did not move the streak. A 15 minute break read 0s of 900s.
- Unit tests: focus-workspace-core and focus-workspace-records, 21 passed. Browser smoke passed.
- No uncaught page exceptions in the room, filing, or streak sessions.

Earlier round-2 session, checked in Chromium on `http://127.0.0.1:8000/focus-workspace/` (SwiftShader). The room count in this list is the four-room build, not the current 100-room files:

- One draft invoice per room. Editing qty 2 and amount 40 saved total 80, with the other lines still unpriced. Body said not emailed.
- Work board showed BACKLOG / NEXT / NOW / DONE, including “Action:” cards from meeting steps.
- Room list read “4 loaded / 100”. Quote Calculator switched the crew and the camera. Vendor Payables (not shipped) stayed unloaded and said so. The other rooms kept running.
- Asking “who is on duty” three times queued a local shortcut proposal. Approving it does not change the program.
- Unit tests: focus-workspace-core (14) and focus-workspace-records (5). Browser smoke passed after the inbox selector followed the pinned invoice.
- No uncaught page exceptions in that session.

## Completed, with evidence

- Room 001 catalog, skill index, deduped utterances, and 317 task templates generated by `data/build_catalog.py` from the owner JSON. No client names or prices were copied in.
- Pure clock, quote math, payables float-gap, timer, schedule, router, storage, and office runner. `node --test automation_200/mission_control/tests/focus-workspace-core.test.mjs` passed (14 tests) on this machine before the browser pass.
- Chrome, headless, SwiftShader, page served from `dist/`:
  - 3D canvas showed the room at night (about 22:52 local) and at 10:00 after the scrubber. Day crew read Working. Windows went dark at night and blue by day.
  - `Hey CF, new invoice from the template shape` status: “Invoice Desk Sentinel drafted invoice INV-2026-12-14-18. It is not issued and it was not emailed.”
  - Copy produced “Draft invoice INV-2026-12-14-18 (copy)”. Trash toast named that copy. Undo restored it.
  - Reload status: “Office restored from this browser.” The invoice and the copy were still in the inbox.
  - No uncaught page exceptions in that session.
- Mission Control nav links to `./focus-workspace/`. `site_deploy/verify_live.py` expects the marker `CF-0 Focus workspace` on `mission-control/focus-workspace/`.

## Decisions

- Every room ships a crew file. The page starts room 001. Opening another fetches `data/<id>.json` and, if the file is missing, says so without stopping the loaded crews. One room is drawn.
- The host starts those ten agents when the office opens, unless that person was Stopped (a hold flag). Reset stops one agent and clears only that memory namespace. The catalog still says the source default is stopped.
- Shifts are a host assignment, not in the source catalog: agents 01–06 day (08:00–17:00), 07–08 swing (14:00–23:00), 09–10 night (00:00–08:00 and 22:00–24:00). That split keeps someone on the clock every hour and lets one night shift cross midnight as two windows of the same calendar day.
- A seed locks to the calendar day. Replay today deletes that day’s schedule cards and rebuilds them. Voice and hand-entered cards stay.
- Fast-forward stops after 48 simulated hours so a forgotten 60× tab cannot fill the store.
- Focus sessions use real timestamps. Pause time is not counted. Under 60 seconds and cancels are not honest completions. A 5 or 15 minute break is a session with mode break, so it cannot count and cannot extend the streak. The streak is consecutive local days with an honest block. There is no circular timer and no ambient audio.
- Schedule outputs are local cards with blank amounts. Sample rows are not loaded. Payables totals are zero until a bill is typed.
- The optional LLM is a session endpoint only. The day and the command loop do not call it.
- High quality is bloom, the office HDRI on reflections, and PCF soft shadows. Cinematic adds SSAO only after a one-pixel probe stays lit. Low quality skips the composer. Characters are CC0 Quaternius rigs. See `CREDITS.md`.
- Agent isolation is separate IndexedDB keys plus a per-agent try/catch. It is not an OS process. The page says so in the catalog note.

## Known defects

- Name plates spread when several people share the whiteboard. They can still overlap if the camera is very close.
- Characters are clothed CC0 models with simple faces, not a scanned cast.
- The command log no longer prefixes a name that the line already starts with.
- iOS Safari, VoiceOver, and a physical phone were not tested. Chromium at 390px and 1440px was.
- Spaceship DNS and TLS for cavemanfocus.com were not touched and are not claimed live.

## Outstanding (from the long spec, not built)

- A circular timer, auto-continue, and an optional office hum are in. The hum is a synthesized loop, not a field recording.
- Progression, XP, anti-farm beyond the honest-session flag, unlocks, prestige.
- Tool-gun spawn, group, and link. Move mode drags and rotates furniture and stores the pose. Cards still drop on File, the cabinet, or a desk.
- Invoice lines, quote math, the payables table, the four-column board, meeting action cards, and the filing cabinet list are in. Issued invoices are not emailed.
- Unknown-type copy opens a thread. A saved reusable copy recipe is not built.
- Feedback has a local argue loop: the office restates the note, the owner can push back, and Accept stores the revision. It is not a model conversation, and it does not edit source.
- Growth proposals appear after the same action three times. Approve stores a local shortcut. Dismiss drops it. Nothing rewrites the program.
- All 100 crews can load. One room is drawn. Cross-agent mail and per-agent workers are not built.
- Google Drive OAuth. Semantic search, day planner, prose debriefs.
- Service worker. Multi-tab locking beyond a settings warning.
- Spaceship upload, the `.si` redirect, and a verified custom-domain certificate.
- Relay allowlist is unchanged. No HP command is queued from this page.

## Next executable step

Measure cinematic versus high on a desktop GPU using `PERF.md`, and replace the low-poly crew with a clothed CC0 or commissioned cast that already has type, drink, and talk clips if the owner still wants a photoreal office.
