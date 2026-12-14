# Focus workspace ledger

## Objective

Ship one working Caveman Focus office at `automation_200/mission_control/dist/focus-workspace/`: a static page, one 3D room, the first ten agents, a real 24-hour day, a Hey CF command that moves someone and files a card, a trash can that deletes, a photocopier that copies, a feedback note tied to a spot, and IndexedDB persistence. The long spec stays on the books. Anything not in this page is listed below instead of being dropped quietly.

## Definition of done for this slice

- The page runs from `python -m http.server` and the files are on the Pages copy path (`dist/` is copied to `mission-control/` by `publish-website.yml`).
- A typed command visibly selects an agent and files a result. Trash and copy survive reload.
- Unit tests and a Chromium smoke cover that loop.
- This ledger names the verified commit, the evidence, and the next step.

## Round 3 checklist

Each line is one ask from the round-3 message. Status is split into implemented, tested, and still open.

1. **All 100 rooms and 1,000 agents, with FPS and memory.**
   - Implemented. `data/room-001.json` through `data/room-100.json` hold 1,000 agents with 1,000 distinct ids. The page boots room 001. Entering a room fetches that crew and leaves the others running. One room is drawn. The other doors are the hallway.
   - Tested in headless Chromium on SwiftShader, 1440×900, no uncaught exceptions. One room: 10 agents, about 2 FPS, 15 MB JS heap. Twelve rooms: 120 agents, about 2 FPS, 23 MB, status “12 rooms in memory.” All 100 rooms: 1,000 agents, about 2 FPS, 124 MB, status “Now in Owner's Bridge. 10 people… 100 rooms in memory.”
   - Still open. That FPS number is the software renderer. It was already about 2 FPS with one room, so it is not a desktop-GPU measurement. Hidden crews stay in memory once opened; they are not drawn in detail.
2. **HD picture, before and after.**
   - Implemented, and short of photoreal. High quality is environment lighting, ACES, a half-resolution bloom, and PCF soft shadows. Monitors have bezels. Chairs have legs. Poses are typing, drinking, talking, carrying, and walking. SSAO was wired, turned the frame black on this GPU, and is not in the live path. `vendor/post/SSAOPass.js` remains.
   - Tested by looking at the earlier day shot beside the current 10:00 shot. People sit and type, the monitors have frames, and the light is a bit warmer. It is the same stylized office.
   - Still open. No clothed cast. SSAO stays off until a one-pixel probe shows the frame is not black.
3. **Grab and place.**
   - Implemented. A card is draggable. Dropping it on File, on the 3D cabinet, or on a desk stores `folder` and `placed` on the card and leaves the card body alone. E beside the cabinet files the selected card into Master Records.
   - Tested. A drop on File listed “Draft invoice INV-2026-12-14-room-001 · placed on file-zone” under Master Records. Rays on the canvas then filed that same card under Master Records (the cabinet) and under Working Documents (a desk). A unit test checks that the invoice body survives filing.
   - Still open. There is no tool-gun, no group, and no link. Furniture does not move.
4. **Filing cabinet.**
   - Implemented. The room has a three-drawer cabinet. The inbox panel lists drawers (Master Records, Working Documents) and the station each card was placed on. A paper stack appears on the cabinet when a card’s station is the cabinet.
   - Tested. After the File drop, the panel read “Master Records · 1” and the status line named that invoice. Clicking the cabinet in the room reports how many cards are in it.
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

Round 3 evidence below was taken on this tree before the commit hash existed. The hash is filled in on the next line once this commit is known.

Commit: pending this round-3 report. Earlier: `88278b3` (100 room files, bloom, poses). Gap check: `5f4dd59`. Records and four rooms: `84ce6a970a5d3ebe1d5c465c480298123a9fe7ca`.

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
- High quality adds a mild UnrealBloom pass (strength 0.18) on top of ACES, PCF soft shadows, and emissive lamps. Low quality and Calm mode skip the bloom. Characters are still original low-poly figures, now with eyes and a walk cycle. Not a clothed cast.
- Agent isolation is separate IndexedDB keys plus a per-agent try/catch. It is not an OS process. The page says so in the catalog note.

## Known defects

- Name plates can still crowd when several people share the whiteboard.
- Characters are simple original figures, not clothed models.
- The command log repeats the person’s name (the line and the prefix).
- iOS Safari, VoiceOver, and a physical phone were not tested. Chromium at 390px and 1440px was.
- Spaceship DNS and TLS for cavemanfocus.com were not touched and are not claimed live.

## Outstanding (from the long spec, not built)

- Circular timer, auto-continue, and ambient audio. Short and long breaks, the day streak, and the stats-wall chart are in.
- Progression, XP, anti-farm beyond the honest-session flag, unlocks, prestige.
- Tool-gun spawn, group, and link. Grab-and-place of a card onto File, the cabinet, or a desk is in, and the placement is stored on the card.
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

Turn SSAO back on only after a one-pixel probe shows the frame is not black, then replace the capsule people with a fuller original mesh if the owner still wants a photoreal cast.
