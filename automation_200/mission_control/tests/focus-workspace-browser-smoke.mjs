// Headless Chromium smoke for the focus workspace. Not an iPhone Safari certificate.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const MIME = { ".html": "text/html; charset=utf-8", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const server = createServer(async (request, response) => {
  let relative = normalize(decodeURIComponent((request.url || "/").split("?")[0])).replace(/^\/+/, "");
  if (!relative || relative.endsWith("/")) relative += "index.html";
  if (relative.startsWith("..") || relative.includes("\\")) {
    response.writeHead(403); response.end("Forbidden"); return;
  }
  try {
    const filename = join(root, relative);
    const buffer = await readFile(filename);
    response.writeHead(200, { "content-type": MIME[extname(filename)] || "text/plain", "cache-control": "no-store" });
    response.end(buffer);
  } catch {
    response.writeHead(404); response.end("Not found");
  }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}/focus-workspace/`;
const profile = await mkdtemp(join(tmpdir(), "cf0-focus-chrome-"));
const chrome = spawn(process.env.CF0_CHROME || "google-chrome", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=swiftshader",
  "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank",
], { stdio: "ignore" });
let socket;
const pending = new Map();
let seq = 0;
const failures = [];

try {
  let wsUrl = "";
  for (let i = 0; i < 100 && !wsUrl; i += 1) {
    try {
      const raw = await readFile(join(profile, "DevToolsActivePort"), "utf8");
      const port = Number(raw.trim().split(/\r?\n/)[0]);
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      wsUrl = targets.find(item => item.type === "page")?.webSocketDebuggerUrl || "";
    } catch { /* chrome still booting */ }
    if (!wsUrl) await pause(100);
  }
  if (!wsUrl) throw new Error("Chrome CDP endpoint unavailable");
  socket = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
    if (message.method === "Runtime.exceptionThrown") {
      failures.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text || "exception");
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("CDP timeout " + method)); }, 15000);
    pending.set(id, message => { clearTimeout(timer); resolve(message); });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const value = async expression => {
    const message = await send("Runtime.evaluate", { expression, returnByValue: true });
    return message.result?.result?.value;
  };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url: origin });
  let status = "";
  for (let i = 0; i < 40; i += 1) {
    status = await value("document.getElementById('office-status')?.textContent || ''");
    if (status && !status.startsWith("Loading")) break;
    await pause(250);
  }
  assert.match(status, /Office/, "office did not leave the loading state: " + status);
  const overflow = await value("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1");
  assert.equal(overflow, true, "390px layout overflows horizontally");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await pause(400);
  await value("document.getElementById('time-scrub').value = '600'; document.getElementById('time-scrub').dispatchEvent(new Event('change', { bubbles: true }));");
  await value("document.getElementById('command-input').value = 'Hey CF, new invoice from the template shape'; document.getElementById('command-send').click();");
  let heard = "";
  for (let i = 0; i < 30; i += 1) {
    heard = await value("document.getElementById('office-status').textContent");
    if (/not issued/i.test(heard)) break;
    await pause(300);
  }
  assert.match(heard, /not issued/i, "voice command did not draft an invoice: " + heard);
  const card = await value("[...document.querySelectorAll('#inbox-list button.card')].find(node => /Draft invoice/.test(node.textContent))?.textContent || ''");
  assert.match(card, /Draft invoice/);
  await value("const card=[...document.querySelectorAll('#inbox-list button.card')].find(node => /Draft invoice/.test(node.textContent)); card.click(); document.getElementById('copier-zone').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));");
  await pause(300);
  const copied = await value("document.getElementById('inbox-list').innerText");
  assert.match(copied, /\(copy\)/);
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("focus workspace smoke passed");
} finally {
  try { socket?.close(); } catch { /* already closed */ }
  chrome.kill();
  server.close();
  await pause(400);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
