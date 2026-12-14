# Focus workspace ledger

## Objective

Ship one working Caveman Focus office at `automation_200/mission_control/dist/focus-workspace/`: a static page, one 3D room, the first ten agents, a real 24-hour day, a Hey CF command that moves someone and files a card, a trash can that deletes, a photocopier that copies, a feedback note tied to a spot, and IndexedDB persistence. The long spec stays on the books. Anything not in this page is listed below instead of being dropped quietly.

## Definition of done for this slice

- The page runs from `python -m http.server` and the files are on the Pages copy path (`dist/` is copied to `mission-control/` by `publish-website.yml`).
- A typed command visibly selects an agent and files a result. Trash and copy survive reload.
- Unit tests and a Chromium smoke cover that loop.
- This ledger names the verified commit, the evidence, and the next step.

## Round 3 checklist

1. **Rooms 005–100.** Done. `data/room-001.json` through `data/room-100.json` are generated from the agents catalog (1.6 MB together). The page starts with room 001 only. Entering another room fetches that crew and leaves the others running. Browser: room 100, Owner's Bridge, showed 10 people and “11 rooms in memory” after ten earlier rooms had been opened (110 agents). On this machine’s software GL the idle frame rate was about 2 FPS and `performance.memory` reported about 23 MB of JS heap. One detailed room is drawn; the other doors are the hallway. A real GPU was not available, so that FPS number is the software renderer, not a claim about a desktop GPU.
2. **2026 HD picture.** Partial, and the black SSAO frame was rejected. SSAO was wired, multiplied the picture to black on this GPU, and was taken back out of the live path. The files stay in `vendor/post/SSAOPass.js`. The live high path is environment lighting, a half-resolution bloom, PCF soft shadows, bezeled monitors, chair legs, and poses for typing, drinking, talking, carrying, and walking. Side by side with the earlier day shot, the room reads the same stylized office with a bit more glow and pose, not a photoreal jump.
3. **Grab, file, breaks, charts.** Done and browser-tested. File on a selected card stored it under Master Records. A 5 minute break started and the readout said it was running 0s of 300s. The stats wall showed one day, 138 filed cards, and honest focus blocks at 0.

## Round 2 checklist

Each line is the owner’s round-2 ask, then whether it is done, and whether a browser session showed it.

1. **Real records.** Done and browser-tested. Invoice lines edit to a real total (qty 2 × 40 = 80, other lines left unpriced, not emailed). The quote form computed material 20, 2 stock units, markup total 23, and “next bar in 8.” A vendor bill “Steel supplier” for 80 showed unpaid 80 and status FLOAT GAP. The board has BACKLOG / NEXT / NOW / DONE, and the day moves cards (the midnight summary reported DONE 390 and NOW 6).
2. **2026 HD visuals and first-person walk.** Partly done. Orbit and Walk both work. Walk was browser-tested: the button said “Walk mode. WASD moves…”, the view dropped to eye height, and the camera moved from 4.80,4.55 to 4.67,4.42 while W was held. Chairs have legs, monitors have bezels, people sit at desks, and rooms other than the one you are in drop plants and lamps (level of detail). Bloom stays a mild pass. This is still a stylized office, not a photoreal 2026 scene.
3. **Meetings and the end-of-day summary.** Done and browser-tested. Meeting steps file agenda lines and “Action:” board cards. After 60× crossed midnight, the page showed “Daily summary 2026-12-14” with invoice, quote total 23, payables, board counts, and meeting action counts. It said nothing was emailed.
4. **Rooms.** Done for four working rooms, architected for 100, browser-tested. The list read “4 loaded / 100”. Quote Calculator swapped the crew and the camera. Vendor Payables, which has no crew file, stayed unloaded and said so. Each loaded agent keeps its own memory namespace and schedule. The other 96 rooms are names only.
5. **Argue-loop feedback.** Done and browser-tested. Saving “The lamp is too bright” produced a proposal that does not edit the program. Pushing back with “Make it warmer, not just dimmer” replaced the proposal. Accept stored that revision and said the page source was not changed.
6. **Self-growth.** Done and browser-tested. “Who is on duty” three times queued a shortcut proposal. Approve left “1 local shortcut(s) approved. The program was not changed.”

## Current verified checkpoint

Commit: `cafee1c` (100 rooms, lazy load, bloom). Gap check: `5f4dd59`. Records and four rooms: `84ce6a970a5d3ebe1d5c465c480298123a9fe7ca`.

This round, checked in Chromium on `http://127.0.0.1:8000/focus-workspace/` (SwiftShader):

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

- Rooms 001–004 ship a crew and run at once. Rooms 005–100 are named doors. Opening one fetches `data/<id>.json` and, if the file is missing, says so without stopping the loaded crews.
- The host starts those ten agents when the office opens, unless that person was Stopped (a hold flag). Reset stops one agent and clears only that memory namespace. The catalog still says the source default is stopped.
- Shifts are a host assignment, not in the source catalog: agents 01–06 day (08:00–17:00), 07–08 swing (14:00–23:00), 09–10 night (00:00–08:00 and 22:00–24:00). That split keeps someone on the clock every hour and lets one night shift cross midnight as two windows of the same calendar day.
- A seed locks to the calendar day. Replay today deletes that day’s schedule cards and rebuilds them. Voice and hand-entered cards stay.
- Fast-forward stops after 48 simulated hours so a forgotten 60× tab cannot fill the store.
- Focus sessions use real timestamps. Pause time is not counted. Under 60 seconds and cancels are not honest completions. The full break / streak UI is not built.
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

- Full pomodoro surface: circular timer, short and long breaks, auto-continue, streaks, charts, ambient audio.
- Progression, XP, anti-farm beyond the honest-session flag, unlocks, prestige.
- Tool-gun spawn, grab, group, link, and saved layout on every record.
- Invoice lines, quote math, the payables table, the four-column board, and meeting action cards are in. Filing is still a note, not a cabinet. Issued invoices are not emailed.
- Unknown-type copy opens a thread. A saved reusable copy recipe is not built.
- Feedback has a local argue loop: the office restates the note, the owner can push back, and Accept stores the revision. It is not a model conversation, and it does not edit source.
- Growth proposals appear after the same action three times. Approve stores a local shortcut. Dismiss drops it. Nothing rewrites the program.
- Four rooms run. Ninety-six are indexed and not crewed. Cross-agent mail and per-agent workers are not built.
- Google Drive OAuth. Semantic search, day planner, prose debriefs.
- Service worker. Multi-tab locking beyond a settings warning.
- Spaceship upload, the `.si` redirect, and a verified custom-domain certificate.
- Relay allowlist is unchanged. No HP command is queued from this page.

## Next executable step

Turn SSAO back on only after a one-pixel probe shows the frame is not black, then replace the capsule people with a fuller original mesh if the owner still wants a photoreal cast.
