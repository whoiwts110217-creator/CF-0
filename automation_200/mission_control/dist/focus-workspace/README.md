# CF-0 Focus workspace (v1)

A local office for one room of ten agents. The day runs on a 24-hour clock. A typed or spoken “Hey CF” request interrupts the person whose skills match, they walk to the object, and a real card lands in the inbox. Trash deletes. The photocopier copies. Nothing here talks to the public relay.

This is a static page: HTML, CSS, and native ES modules. three.js is vendored. There is no build step and no `npm install`.

## Run it

From the repository root:

```text
python -m http.server 8000 --bind 127.0.0.1 --directory automation_200/mission_control/dist
```

Open `http://127.0.0.1:8000/focus-workspace/`. Do not use `file://`; ES modules and IndexedDB need an HTTP origin.

On GitHub Pages, after the publish workflow copies `dist/`, the same folder is `https://whoiwts110217-creator.github.io/CF-0/mission-control/focus-workspace/`. Links inside the page are relative, so that path and a local server both work. A merge is not, by itself, proof the live site has updated.

Mission Control links here as **Focus workspace**. Personal cards are not CF-200 work orders.

## What you can do

- Orbit the room, or press **Walk** and use WASD. Esc releases the pointer. **E** uses a nearby station.
- **1× / 10× / 60×** and the time scrubber move the office clock. **Now** snaps back to your local time. Lighting follows dawn, day, dusk, and night.
- Ten people from room 001 (Invoice Desk) cover the day. Six work 08:00–17:00, two work 14:00–23:00, two cover 22:00–08:00. The floor is staffed every hour.
- Tasks come from `data/task-library.json` (a few hundred templates). The same seed replays the same day. **Replay today** replaces that day’s schedule cards and keeps cards you created by voice.
- **Hey CF, …** or the text box. Hold to talk uses the Web Speech API when the browser has it. Replies use `speechSynthesis` when that box is checked. Matching is local, against `data/utterances.json` and the agents’ skills. If nothing matches, the office says so and changes nothing.
- Drop a card on **Trash** (or press Delete). Undo lasts 10 seconds, then the card is gone after reload. An issued invoice asks first.
- Drop a card on **Copy**. The duplicate has a new id and a “(copy)” title. The original stays. Issued copies come back as drafts.
- **Feedback** grabs the canvas, lets you mark a rectangle, and saves the note on that spot. In the 2D view there is no screenshot; the note is still saved and the page says so.
- **Export** downloads the document. **Import** replaces it only after you confirm a valid file. A bad file is rejected and the current records stay.

Records live in IndexedDB (`cf0.focus_workspace.v1`), with a separate key per agent memory namespace. Settings only (speed, seed, calm mode, 2D, speech, quality) use `localStorage` key `cf0.focus-workspace.v1`. If that value is invalid, it is left in place.

If WebGL is missing, or you check **2D floor**, the same crew, clock, and cards stay usable.

An optional model endpoint can be typed for one session. It is not saved and it is not called unless you press **Send this command to the endpoint** and confirm. No API key is stored. The office loop does not need one.

## Tests

```text
node --test automation_200/mission_control/tests/focus-workspace-core.test.mjs
node automation_200/mission_control/tests/focus-workspace-browser-smoke.mjs
```

The browser smoke needs Chrome (`google-chrome`, or `CF0_CHROME`). It checks a 390px width and the invoice / copy loop in Chromium. It does not certify iOS Safari or VoiceOver.

## Hosting note

The purchased production target in the long spec is `https://cavemanfocus.com` on Spaceship, with `cavemanfocus.si` redirecting. DNS, TLS, and the hosting account were not changed or verified from this checkout. GitHub Pages remains the public repo site. Upload this folder as static files when that host is ready. Do not put tokens in the page.

## What v2 should add next

The long spec is larger than this page. The ledger lists every deferred area. The next slices, in order:

1. Finish the business editors on the real cards: invoice lines and totals, the quote form (the math is already here), payables rows (a bill form is already here), meeting notes, and a NOW / NEXT / BACKLOG / Done board.
2. Load rooms 2–100 on demand. Do not start a thousand model sessions.
3. The full focus timer: breaks, an honest streak, and the anti-farm rules already sketched in `timer.mjs`.
4. Growth proposals the owner can dismiss. No self-edits, no relay allowlist changes.
5. Grab, move, and place, saved on the card. A separate bloom pass only if the emissive highlights are not enough.

`LEDGER.md` is the running account of what was tested and what is still open.
