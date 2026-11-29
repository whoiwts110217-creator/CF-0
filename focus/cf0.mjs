// cf.attr.v1=Q0FWRU1BTiBGT0NVU3xLSUFSQSBMWU5OLVJPU0UuIFNNSVRI
// Public CF-0 job builder and receipt reading. The token never enters a job.

export const ALLOWED = ["ping", "hp_status", "sidecar_verify", "open_notepad"];
export const REPO = "whoiwts110217-creator/CF-0";
export const TOKEN_KEY = "cf_focus_github_token_v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function buildJob(action, now, id) {
  if (!ALLOWED.includes(action)) throw new Error("action_not_allowed");
  if (!UUID.test(id)) throw new Error("bad_id");
  if (!Number.isInteger(now)) throw new Error("bad_time");
  return { v: 1, id, action, issued: now, expires: now + 7200, args: {} };
}

export function validateJob(job, now) {
  if (!job || typeof job !== "object") return "invalid_schema";
  const keys = Object.keys(job);
  if (keys.length !== 6 || ["v", "id", "action", "issued", "expires", "args"].some((key) => !keys.includes(key))) return "invalid_schema";
  if (!UUID.test(job.id)) return "bad_id";
  if (job.v !== 1) return "bad_version";
  if (!ALLOWED.includes(job.action)) return "action_not_allowed";
  if (!job.args || typeof job.args !== "object" || Array.isArray(job.args) || Object.keys(job.args).length !== 0) return "invalid_arguments";
  if (!Number.isInteger(job.issued) || !Number.isInteger(job.expires)) return "expired_or_future";
  if (!(job.issued - 180 <= now && now <= job.expires) || job.expires - job.issued > 86400 || job.expires <= job.issued) return "expired_or_future";
  if (JSON.stringify(job).length > 4096) return "oversize";
  return "";
}

export function contentsBody(job) {
  const json = JSON.stringify(job);
  const content = btoa(json);
  return {
    path: `command_queue/inbox/${job.id}.json`,
    message: `queue ${job.action} ${job.id}`,
    content,
    branch: "main",
  };
}

export function parseReceipt(raw) {
  let data = raw;
  if (typeof raw === "string") {
    try { data = JSON.parse(raw); } catch { return { ok: false, error: "unreadable" }; }
  }
  if (!data || typeof data !== "object" || data.v !== 1 || typeof data.id !== "string" || typeof data.status !== "string") {
    return { ok: false, error: "unexpected-receipt" };
  }
  return { ok: true, id: data.id, status: data.status, result: data.result || null };
}

export function receiptPhase(job, receipt, now) {
  if (!receipt) return now > job.expires ? "expired" : "submitted";
  if (!receipt.ok) return "received";
  if (receipt.status === "completed") return "verified";
  if (receipt.status === "failed" || receipt.status === "error") return "failed";
  return "executed";
}

export function healthFlame(health, fetchedAt, now) {
  if (!health) return { flame: "out", reason: "health file was not read" };
  const collected = Date.parse(health.collected_utc || "");
  if (!Number.isFinite(collected)) return { flame: "out", reason: "health has no timestamp" };
  const ageHours = (now - collected) / 3600000;
  if (health.error) return { flame: "out", reason: String(health.error) };
  if (ageHours > 48) return { flame: "dim", reason: `last collected ${health.collected_utc}` };
  return { flame: "bright", reason: `last collected ${health.collected_utc}`, fetchedAt };
}

export const WAR_HORN = [
  "Only the signed-in owner at the HP can stop the relay.",
  "Open Windows Task Scheduler, find CavemanFocusCF0Relay, and choose Disable. If it says Running, choose End.",
  "A GitHub job, this page, or a chat message cannot stop the HP.",
  "Do not delete relay.sqlite3 to force a retry.",
];
