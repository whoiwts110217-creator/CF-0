#!/usr/bin/env python3
"""Build the v1 room catalog, skill index, utterance index, and task library.

The companion JSON files are owner inputs and are not committed. Pass their
paths if you regenerate. The JSON written next to this script is what the
static app loads.

No private client names, prices, or credentials are introduced here.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent

SHIFTS = {
    0: "day", 1: "day", 2: "day", 3: "day", 4: "day", 5: "day",
    6: "swing", 7: "swing",
    8: "night", 9: "night",
}


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def pack_room(room: dict, by_id: dict, source_schema: str) -> dict:
    agents = []
    for index, agent in enumerate(room["agents"]):
        resolved = []
        for sid in agent["skills"]:
            skill = by_id[sid]
            resolved.append({
                "id": skill["id"],
                "name": skill["name"],
                "action": skill["real_action"],
                "requires_llm": bool(skill["requires_llm"]),
            })
        ind = agent["independence"]
        agents.append({
            "id": agent["id"],
            "name": agent["name"],
            "role": agent["role"],
            "brief": agent["brief"],
            "real_actions": agent["real_actions"],
            "skills": resolved,
            "skillActions": [s["action"] for s in resolved],
            "shift": SHIFTS[index],
            "roomId": room["id"],
            "roomName": room["name"],
            "shift_note": "Assigned by the office host so ten people cover day, swing, and night. The source catalog does not include shifts.",
            "independence": {
                "memory_namespace": ind["memory_namespace"],
                "config_namespace": ind["config_namespace"],
                "prompt_ref": ind["prompt_ref"],
                "permissions": ind["permissions"],
                "tool_scope": ind["tool_scope"],
                "budget": ind["budget"],
                "log_namespace": ind["log_namespace"],
                "lifecycle": ind["lifecycle"],
                "version": ind["version"],
                "failure_isolation": ind["failure_isolation"],
                "shared_state": ind["shared_state"],
                "messaging": ind["messaging"],
            },
        })
    out = {
        "schema": "cf0.focus_workspace.room.v1",
        "source_schema": source_schema,
        "room_id": room["id"],
        "slug": room["slug"],
        "name": room["name"],
        "category": room["category"],
        "description": room["description"],
        "agent_count": len(agents),
        "loaded": True,
        "agents": agents,
    }
    return out


def write_rooms(agents_doc: dict, skills_doc: dict, keep: int = 4) -> None:
    by_id = {s["id"]: s for s in skills_doc["skills"]}
    index = []
    for n, room in enumerate(agents_doc["rooms"]):
        loaded = n < keep
        index.append({
            "id": room["id"],
            "slug": room["slug"],
            "name": room["name"],
            "category": room["category"],
            "description": room["description"],
            "loaded": loaded,
            "agent_count": len(room["agents"]),
        })
        if loaded:
            packed = pack_room(room, by_id, agents_doc.get("schema"))
            (HERE / f"{room['id']}.json").write_text(json.dumps(packed, separators=(",", ":")) + "\n", encoding="utf-8")
    building = {
        "schema": "cf0.focus_workspace.building.v1",
        "room_pitch": 24,
        "loaded_count": keep,
        "room_count": len(index),
        "note": "Every room ships a crew file. The page starts one room and fetches the others when you enter them. Each crew keeps its own memory namespace and schedule.",
        "rooms": index,
    }
    (HERE / "building.json").write_text(json.dumps(building, indent=2) + "\n", encoding="utf-8")


def write_skills(skills_doc: dict) -> None:
    slim = [{
        "id": s["id"],
        "name": s["name"],
        "action": s["real_action"],
        "category": s["category"],
        "requires_llm": bool(s["requires_llm"]),
        "unlock": s.get("unlock", ""),
    } for s in skills_doc["skills"]]
    out = {"schema": "cf0.focus_workspace.skills.v1", "count": len(slim), "skills": slim}
    (HERE / "skills.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")


def write_utterances(utt_doc: dict) -> None:
    seen = set()
    rows = []
    for u in utt_doc["utterances"]:
        key = u["text"].strip().lower()
        if key in seen:
            continue
        seen.add(key)
        rows.append({
            "id": u["id"],
            "category": u["category"],
            "text": u["text"],
            "intent": u["intent"],
            "executable_without_llm": bool(u["executable_without_llm"]),
        })
    out = {
        "schema": "cf0.focus_workspace.utterances.v1",
        "source_count": utt_doc.get("count"),
        "count": len(rows),
        "deduped": True,
        "utterances": rows,
    }
    (HERE / "utterances.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")


def add(tasks, *, category, station, shifts, skills, duration, kind, titles, body):
    for title in titles:
        tasks.append({
            "category": category,
            "station": station,
            "shifts": shifts,
            "skills": skills,
            "durationMin": duration,
            "beat": False,
            "title": title,
            "output": {"kind": kind, "title": title, "body": body, "sample": False},
        })


def write_library() -> None:
    quote_skills = [
        "quote.new_empty", "quote.bar_math", "quote.markup", "quote.validate", "quote.compare",
    ]
    invoice_skills = ["invoice.create", "invoice.export"]
    pay_skills = ["payables.float_gap", "payables.partial", "payables.summary"]
    board_skills = ["board.move", "board.owner_gate"]
    tasks = []

    beats = [
        ("beat-arrive", "Arrive and settle in", "arrive", "entrance", 8, "routine",
         "On site for this shift. No client meeting has started."),
        ("beat-inbox", "Check the local inbox", "inbox", "inbox", 18, "note",
         "Triage of cards already in this browser. Nothing was fetched from email."),
        ("beat-coffee", "Coffee break", "coffee", "microwave", 10, "routine",
         "Short break. This does not count as focus time."),
        ("beat-standup", "Standup at the whiteboard", "standup", "whiteboard", 15, "note",
         "Day crew names what is in progress. No external calendar was read."),
        ("beat-prep", "Clear the desk before standup", "deep_work", "desk", 15, "routine",
         "Desk cleared. No record was completed."),
        ("beat-lunch", "Lunch", "lunch", "fridge", 30, "routine",
         "Meal break. Pause time is not focus time."),
        ("beat-print", "Print and photocopy the latest draft", "print", "copier", 12, "filing",
         "A local duplicate is only created when a card is actually dropped on the copier."),
        ("beat-report", "Write the end-of-shift report", "report", "desk", 15, "report",
         "Shift report from work finished in this browser today."),
        ("beat-handoff", "Hand off notes to the next shift", "handoff", "inbox", 12, "handoff",
         "Note left for the next crew. They read it from this device only."),
        ("beat-monitor", "Monitor the local queue", "monitor", "desk", 20, "note",
         "Checked local cards and the activity log. No remote monitor was contacted."),
        ("beat-research", "Overnight research note", "research", "desk", 30, "research",
         "Local research prompt for the owner. No web page was fetched and no source was invented."),
        ("beat-backup", "Prepare a local backup checklist", "backup", "filing", 25, "backup",
         "Checklist only. Use Export to download the store. Nothing was uploaded."),
        ("beat-overnight", "Open overnight coverage", "monitor", "desk", 20, "note",
         "Night crew is covering the office. Day crew is off shift."),
    ]
    library = []
    for bid, title, category, station, dur, kind, body in beats:
        library.append({
            "id": bid,
            "title": title,
            "category": category,
            "station": station,
            "shifts": ["day", "swing", "night"],
            "skills": [],
            "durationMin": dur,
            "beat": True,
            "output": {"kind": kind, "title": title, "body": body, "sample": False},
        })

    add(tasks, category="invoice", station="desk", shifts=["day", "swing"], skills=invoice_skills,
        duration=25, kind="invoice", body="Draft invoice. Bill-to, amounts, and send state stay blank until the owner fills them. Nothing is emailed.",
        titles=[
            "Draft a blank invoice from the template shape",
            "Assign the next local invoice number",
            "Leave bill-to empty on the new draft",
            "Add a labor line with the amount still blank",
            "Add a materials line with the amount still blank",
            "Put two jobs on one draft invoice",
            "Write an internal note that stays off the send packet",
            "Set payment terms to a field the owner still has to fill",
            "Check the draft is not marked issued",
            "Prepare a local export and stop before any send",
            "File the draft invoice under Working Documents",
            "Reconcile the draft total against its blank lines",
            "Note on the draft that nothing was emailed",
            "Separate the owner identity fields from the line items",
            "Start a second draft instead of editing an issued invoice",
            "Copy the invoice number into the handoff note",
            "Mark the draft valid-until date blank",
            "List which lines are still missing an amount",
            "Keep payment-method notes internal",
            "Review the draft for a hard-coded client name and remove it",
            "Attach the draft to today's work board as NEXT",
            "Confirm the from-field is the owner's local setting, not a sample",
            "Hold the draft until the quote it follows is accepted",
            "Write the draft date as a local calendar date",
            "Check there is no outbound send button on this draft",
            "Add a third blank line for a return trip",
            "Stamp the draft 'not sent'",
            "Compare the draft number with the last local number",
            "Leave tax blank rather than invent a rate",
            "Park the draft in the inbox for the owner",
            "Note a follow-up to ask for the bill-to name",
            "Record that export is a download, not an email",
            "Strip placeholder totals of zero from the spoken summary",
            "Ask the owner before voiding, and do not void it now",
            "Keep the issued flag false",
            "Hand the draft to the auditor on the next pass",
        ])
    add(tasks, category="quote", station="desk", shifts=["day"], skills=quote_skills,
        duration=25, kind="quote", body="Quote shell. No sample prices. Markup and margin stay labeled as different things. The bar-threshold math runs only from numbers the owner enters.",
        titles=[
            "Open an empty quote shell with no sample numbers",
            "Show where the next stock bar would jump the cost",
            "Label markup separately from margin",
            "Check usable length against piece length",
            "Leave the shop rate blank until the owner types it",
            "Set a follow-up date with no dollar amount",
            "Compare this shell with an empty past-jobs list",
            "Refuse a usable length shorter than one piece",
            "Note kerf and end waste as part of usable length",
            "Keep pieces-per-stock visible before the total",
            "Do not load sample rows into the live quote",
            "Write the customer label as a blank field",
            "Record material type as unset",
            "Leave consumables at blank, not zero disguised as a fact",
            "Leave outside services blank",
            "Show stock units only after pieces needed is known",
            "Explain the bar threshold in the quote note",
            "Keep a zero markup distinct from an unknown markup",
            "Flag a negative length as invalid",
            "Prepare the quote as a draft card in the inbox",
            "Note that past jobs are empty until the owner imports them",
            "Write valid-until as blank",
            "Separate labor hours from the shop rate",
            "Do not treat margin math as markup math",
            "Hold the quote total until cost inputs exist",
            "File the quote shell under Working Documents",
            "Add the quote follow-up to the work board",
            "Check the quote number is local and new",
            "Leave stock price blank",
            "Describe the jump when pieces cross the next bar",
            "Keep the quote off any send packet",
            "Ask the owner for piece length instead of guessing",
            "Record that SAMPLE rows are not part of this shell",
            "Hand the shell to the keeper for the next edit",
            "Note the quote is not an invoice",
            "List the missing inputs on the card",
        ])
    add(tasks, category="payables", station="desk", shifts=["day", "swing"], skills=pay_skills,
        duration=20, kind="payable-summary", body="Summary of vendor bills stored on this device. If none are stored, the unpaid total is zero and the ledger is honestly empty.",
        titles=[
            "Read the unpaid total from the local ledger",
            "Report an empty ledger when no vendor rows exist",
            "Compute float gap only when both dates are present",
            "Separate amount paid from the billed amount",
            "List bills due in the next seven days",
            "Mark paid rows as PAID and leave them out of exposure",
            "Flag OVERDUE only from the due date and the local today",
            "Do not invent a vendor name to fill the list",
            "Note a partial payment without closing the bill",
            "Sum unpaid exposure from stored rows only",
            "Show TIGHT and FLOAT GAP as words, not color alone",
            "Leave the customer-check date blank when it is unknown",
            "Keep SAMPLE rows out of this summary",
            "Write the cushion as unknown when dates are missing",
            "Group unpaid rows for the swing-shift handoff",
            "Check a bill linked to a customer invoice still on file",
            "Record the reference field as empty until the owner types it",
            "Do not mark a bill paid because the summary was opened",
            "List vendor terms as unset",
            "Prepare the payables note for the owner",
            "Count due-soon rows from real due dates",
            "Ignore trashed bills in the unpaid total",
            "State that no bank was contacted",
            "Hand the summary to the steward",
            "Keep the ledger device-local",
            "Note which bills have no expected customer date",
            "Refresh the summary after a bill is edited",
            "Write the float-gap definition in the card body",
        ])
    add(tasks, category="meeting", station="whiteboard", shifts=["day", "swing"], skills=board_skills + invoice_skills,
        duration=20, kind="meeting", body="Meeting prep with a blank agenda. No attendees were imported. Nothing is emailed.",
        titles=[
            "Start a meeting prep note with a blank agenda",
            "Add a risk line with no client name",
            "Leave the decision owner as a role, not a person, until filled",
            "Add an empty follow-up the owner can turn into a task",
            "Write goals as questions still to be answered",
            "Note that attendee details stay on this device",
            "Do not send a calendar invite",
            "Park the prep note in the inbox",
            "Add a materials question to the agenda",
            "Add a schedule question to the agenda",
            "Record that no decision has been made yet",
            "List open risks as unconfirmed",
            "Tie the prep note to the quote shell if one exists",
            "Tie the prep note to the draft invoice if one exists",
            "Write the meeting date as unset",
            "Keep the note editable after the standup",
            "Hand the prep note to the guide",
            "Add a 'needs owner yes' line",
            "Separate decisions from discussion",
            "Close the prep only when the owner marks it resolved",
            "File the prep under Working Documents",
            "Leave the room name generic",
        ])
    add(tasks, category="board", station="inbox", shifts=["day", "swing", "night"], skills=board_skills,
        duration=15, kind="task", body="Work board card. Column is local. Nobody was assigned outside this browser.",
        titles=[
            "Add a NOW card for the draft the owner is waiting on",
            "Move a finished local card to Done Log",
            "Park a blocked card in BACKLOG with the blocker named",
            "Flag a card as needs owner yes",
            "Keep the owner role generic until a name is typed",
            "Review NEXT before adding another card",
            "Split a vague card into a smaller next step",
            "Do not invent a completed card to make the board look full",
            "Write the blocker in words",
            "Leave DONE cards in the log after the shift",
            "Check NOW is short enough to finish today",
            "Hand a NEXT card to the incoming shift",
            "Refuse to clear the board as a reset of history",
            "Note which cards have no due date",
            "Keep sample cards off the board",
            "Add a follow-up card from the meeting prep",
            "Mark a card waiting on a quote input",
            "Mark a card waiting on a vendor amount",
        ])
    add(tasks, category="filing", station="filing", shifts=["day", "swing", "night"], skills=[],
        duration=15, kind="filing", body="Filing note for the local cabinet: Incoming, Master Records, Working Documents, or release archives. No Drive upload.",
        titles=[
            "Sort a card into Incoming — To Classify",
            "Move a finished draft note toward Master Records",
            "Leave working drafts in Working Documents",
            "Do not file a card that is still trashed",
            "Write the folder role on the card",
            "Keep account materials out of the public export",
            "Note that Drive is not connected",
            "Offer import and export instead of a sync",
            "Check the card has no phone number in the body",
            "Check the card has no street address in the body",
            "Group today's reports for the cabinet",
            "Leave release archives empty until the owner exports",
            "Mark a card unclassified rather than guess a folder",
            "File the handoff note where the next shift will see it",
            "Separate quote shells from invoices",
            "Separate payables summaries from customer drafts",
            "Refuse to delete a file by filing it",
            "Note the cabinet is this browser's store",
            "List unclassified cards for the night crew",
            "Stamp a filed card with the local date",
            "Keep a copy's new id when filing the duplicate",
            "Do not file SAMPLE data as a master record",
        ])
    add(tasks, category="follow_up", station="phone", shifts=["day", "swing"], skills=[],
        duration=15, kind="task", body="Follow-up task. No call was placed. The owner decides whether to contact anyone.",
        titles=[
            "Write a follow-up to fill the quote's missing piece length",
            "Write a follow-up to fill the invoice bill-to",
            "Write a follow-up to confirm a vendor due date",
            "Write a follow-up that needs owner yes before any send",
            "Schedule the follow-up as unscheduled until a date is typed",
            "Keep the follow-up off email",
            "Note the follow-up came from the meeting prep",
            "Note the follow-up came from the quote shell",
            "Leave the contact method blank",
            "Put the follow-up in NEXT",
            "Do not mark the follow-up done because the card exists",
            "Hand the follow-up to the swing crew if the day is ending",
            "Record a second follow-up for the backup export",
            "Keep the wording free of a customer name",
            "Ask the owner to set the due date",
            "Tie the follow-up to a local card id",
            "Leave priority normal until the owner changes it",
            "Write the follow-up as a question",
        ])
    add(tasks, category="call", station="phone", shifts=["day", "swing"], skills=[],
        duration=20, kind="note", body="Call prep note. No telephone call was placed by the workspace.",
        titles=[
            "Prep a call about a blank quote input",
            "Prep a call about a draft invoice that is not issued",
            "Write three questions and no script that invents answers",
            "Note the call is not recorded",
            "Leave the number field empty",
            "List what must not be promised on the call",
            "List what the owner still has to look up",
            "Time-box the prep to this block",
            "File the prep with the meeting note",
            "Add a follow-up placeholder for after the call",
            "Do not mark a call completed",
            "Keep the other party unnamed",
            "Note that outbound contact needs the owner",
            "Separate questions about money from questions about schedule",
            "Hand the prep to the person at the phone station",
            "Stop if the note would require a secret",
        ])
    add(tasks, category="print", station="copier", shifts=["day", "swing"], skills=[],
        duration=12, kind="filing", body="Print desk note. A real duplicate happens only when a card is dropped on the photocopier.",
        titles=[
            "Stack the latest draft for a local copy",
            "Check the copier queue is the inbox, not a printer driver",
            "Remind the room that copy gives the new card its own id",
            "Leave completion history off the copy",
            "Leave issued status off the copy",
            "Offset the copy so it is not the same card",
            "Refuse to copy a card of an unknown kind in silence",
            "Open a note if a copy rule is missing",
            "Keep the original card untouched",
            "File both ids in the handoff",
            "Do not copy a trashed card",
            "Note the copier does not email",
            "Prepare the payables summary for a local copy",
            "Prepare the meeting prep for a local copy",
        ])
    add(tasks, category="deep_work", station="desk", shifts=["day", "swing", "night"], skills=[],
        duration=30, kind="note", body="Deep-work note. This is scheduled office work, not a counted focus session, until the owner starts a focus block.",
        titles=[
            "Read the open draft and list what is blank",
            "Reconcile the work board with the inbox",
            "Write the next concrete step on the active card",
            "Check today's log for a failed command",
            "Untangle two cards that describe the same draft",
            "Name the station the next card belongs at",
            "Review permissions before editing a business card",
            "Leave a short note the next person can trust",
            "Compare the shift plan with what actually finished",
            "Mark a card blocked instead of forcing it",
            "Collect questions for the owner in one note",
            "Do not create a sample customer to test the form",
            "Re-read the handoff from the previous crew",
            "Check no card claims an email was sent",
            "Check no card claims a payment was posted",
            "Update the desk monitor text to the real task",
            "Sit with one quote input until it is either filled or explicitly blank",
            "Sit with one invoice line until it is either filled or explicitly blank",
            "Write what was not done, and why",
            "Keep the note shorter than the work",
            "File the deep-work note in Working Documents",
            "Hand a single next action to the board",
            "Ignore decorative objects when writing the note",
            "Protect the other agents' notes from edits",
        ])
    add(tasks, category="research", station="desk", shifts=["night", "swing"], skills=[],
        duration=25, kind="research", body="Research card for the owner. No network fetch was made. Sources are not invented.",
        titles=[
            "List questions about float gap the owner may want to check",
            "List questions about markup versus margin",
            "Note which public CF-0 docs describe the relay allowlist",
            "Write what this office must not send to the relay",
            "Collect words the owner used in saved voice notes",
            "Outline a tomorrow plan without applying it",
            "Mark the outline as not accepted",
            "Record that an LLM debrief is unavailable without a configured model",
            "Keep the research card device-local",
            "Separate facts in the log from guesses",
            "Ask whether the quote shell needs a past-jobs import",
            "Ask whether the payables ledger needs a first real row",
            "Note the night crew cannot see other agents' private memory",
            "Leave a reading list of in-app panels, not web links",
            "Do not cite a source that was not opened",
            "Hand the questions to the morning crew",
        ])
    add(tasks, category="monitor", station="desk", shifts=["night"], skills=[],
        duration=20, kind="note", body="Monitoring note from the local log and inbox. No external uptime service was queried.",
        titles=[
            "Count open cards by kind",
            "Count trashed cards still inside the undo window",
            "Note agents that are stopped or quarantined",
            "Note whether a focus session is running",
            "Check the activity log for repeated failed commands",
            "Check the inbox for cards marked issued",
            "Write a one-line office status",
            "Do not restart a stopped agent",
            "Do not clear another agent's memory",
            "Flag a budget cap if a single agent hit it",
            "Leave the monitors on for the next pass",
            "Record the local time of this pass",
        ])
    add(tasks, category="backup", station="filing", shifts=["night", "swing"], skills=[],
        duration=20, kind="backup", body="Backup checklist. Export downloads a JSON file to this computer when the owner presses Export. This task does not upload it.",
        titles=[
            "List the stores that Export includes",
            "Remind the owner that screenshots stay out of the default export",
            "Check the document schema name",
            "Note the settings key is separate and small",
            "Do not write the store into the git repo",
            "Do not write the store into the relay queue",
            "Leave a timestamp for the last export if one was downloaded",
            "Write what a restore would replace",
            "Ask for confirmation before any import",
            "Keep the checklist itself as a card",
            "Note IndexedDB is per browser origin",
            "Hand the checklist to the morning crew",
        ])
    add(tasks, category="inbox", station="inbox", shifts=["day", "swing", "night"], skills=[],
        duration=15, kind="note", body="Inbox pass over local cards only.",
        titles=[
            "Separate work cards from routine cards",
            "Surface drafts that are still blank",
            "Surface cards waiting on owner yes",
            "Leave trashed cards out of the active list",
            "Count cards created today",
            "Note a card that failed to copy",
            "Note a card with an unknown type",
            "Group handoff notes at the top of the mental pile",
            "Do not delete during a triage pass",
            "Write what the next reader should open first",
            "Check the daily summary is present near the end of the day",
            "Leave the inbox filter honest about hidden routine cards",
        ])
    add(tasks, category="report", station="desk", shifts=["day", "swing", "night"], skills=[],
        duration=15, kind="report", body="Shift report built from cards and log lines already stored today.",
        titles=[
            "Summarize invoices drafted today",
            "Summarize quote shells opened today",
            "Summarize payables rows actually stored",
            "List commands the owner interrupted the day with",
            "List agents who were stopped",
            "Note focus time only from honest sessions",
            "Separate routine breaks from work products",
            "Write what the next shift should not redo",
            "Write what is still blank",
            "Keep the report free of sample totals",
        ])
    add(tasks, category="handoff", station="inbox", shifts=["day", "swing", "night"], skills=[],
        duration=12, kind="handoff", body="Handoff note for the next shift on this device.",
        titles=[
            "Name the card the next person should open",
            "Name the station that is mid-task",
            "Write the blank fields that are blocking a total",
            "Write who is coming on shift next",
            "Note a voice request that is still open",
            "Note a feedback thread that is unresolved",
            "Leave the copier and trash rules in one line",
            "Do not assign work to a stopped agent",
        ])

    seen = set()
    n = 1
    for task in tasks:
        if task["title"] in seen:
            continue
        seen.add(task["title"])
        task["id"] = f"task-{n:04d}"
        library.append(task)
        n += 1

    out = {
        "schema": "cf0.focus_workspace.task_library.v1",
        "count": len(library),
        "notes": "Templates for the room-001 office day. Outputs are local cards. No sample customers, prices, or sent documents.",
        "tasks": library,
    }
    (HERE / "task-library.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"tasks {len(library)} flex {n-1}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--agents", type=Path, required=True)
    parser.add_argument("--skills", type=Path, required=True)
    parser.add_argument("--utterances", type=Path, required=True)
    args = parser.parse_args()
    write_rooms(load(args.agents), load(args.skills), keep=100)
    write_skills(load(args.skills))
    write_utterances(load(args.utterances))
    write_library()
    print("wrote", HERE)


if __name__ == "__main__":
    main()
