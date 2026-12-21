# CF-0

Caveman Focus (CF-0) is a public command relay.

ChatGPT writes one job file into `command_queue/inbox`. On the Windows HP, `relay/cf_public_relay.py` polls that queue and runs only the allowed commands `ping`, `hp_status`, `sidecar_verify`, and `open_notepad`. When writeback is configured, the relay writes a receipt to `command_queue/receipts`.

`open_notepad` starts `notepad.exe` with no arguments taken from the job. On a non-Windows computer the relay returns an unsupported receipt and does not start a process.

## What works in this checkout

- The checked-in relay allowlist is `ping`, `hp_status`, `sidecar_verify`, and `open_notepad`. Offline tests cover the queue, duplicate handling, receipt checks, and a mocked Notepad launch. A real run on the HP PC is unverified.
- A public `ping` job and a matching receipt are in `command_queue/`. That match is a file check. It does not prove the physical HP ran unattended. Record: [docs/CONTINUITY.md](docs/CONTINUITY.md).
- Separate current source from older notes: [docs/CURRENT_SOURCE_GATEWAY.md](docs/CURRENT_SOURCE_GATEWAY.md).

## Install and run the relay (Windows)

Double-click [SETUP_CF0.bat](SETUP_CF0.bat). It checks Python and Git, puts this repository in `C:\Users\<you>\CavemanFocus\CF-0`, creates the local relay database, and registers the existing five-minute signed-in task. Plain steps, the GitHub token, and how to queue a ping or `open_notepad` job are in [docs/SETUP.md](docs/SETUP.md).

`SETUP_CF0.bat -Uninstall` removes that scheduled task only. It does not delete the database, the token, or the repository folder.

Python 3.10 or newer is required. No extra packages. Offline check, no network: `py -3 relay\cf_public_relay.py ping-demo`.

Do not put secrets in jobs or receipts. Anyone who can commit to `main` can request only the four commands above. A real run on the HP PC is unverified.

Before changing operating rules, read [automation_200/MASTER_OPERATOR_PROMPT.md](automation_200/MASTER_OPERATOR_PROMPT.md), then [automation_200/MASTER_CONTINUITY_PROMPT.md](automation_200/MASTER_CONTINUITY_PROMPT.md).

## Where archived work went

Nothing in this cleanup was deleted. Side projects and paused workflows are under `archive/`. The previous long README is [archive/README-previous.md](archive/README-previous.md).

Archived here: Dreamkiller and the other concept folders, Spider desktop and Spider puzzle, iPhone Skill Foundry, Link Vault, AI Tracker, Clarity Card, Clarity Brief, Clarity Check, First Drop, the Abund.ai integration, and the AI-agent invitation files.

Still in place: `relay/`, `command_queue/`, `automation_200/`, `continuity/`, `tests/`, `bridge/`, `skills/`, `finance/`, `docs/`, `research/`, `experiments/`, `agent-tasks.json`, and `SETUP_CF0.bat`. The older root launchers are in `archive/launchers/`.

Paused GitHub Actions workflows are in `archive/workflows/`. They do not run from there. To re-enable one, move that file back to `.github/workflows/`.

The public website still publishes the archived pages at the same URLs. The publish workflow builds those pages from `archive/`.

## Focus workspace

The personal office is a static page at [automation_200/mission_control/dist/focus-workspace/](automation_200/mission_control/dist/focus-workspace/README.md). It keeps its own browser records. It does not call the relay and it does not add commands to the allowlist.

## License

MIT. Copyright (c) 2026 David Smith. See [LICENSE](LICENSE). Some archived third-party files, including the Dreamkiller emulator, keep their own notices.
