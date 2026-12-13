// Monthly check of the indicator lookup buttons.
//
// The weekly link check only tests each tool's home page. Lookup buttons use
// search addresses that services can change without warning, so this fills
// each lookup in tools.json with a well-known, harmless sample indicator and
// checks it two ways:
//   1. The address: does it still answer, or has it gone, moved to another
//      site, or started bouncing to a login or the home page?
//   2. The page (since improvement item 8): it is opened in headless Chrome,
//      which is already installed on GitHub's runners, and the visible text is
//      read once the page's own code has run. Flagged: an error such as
//      "No valid query", a "log in to" / "create a free account" wall, or a
//      page that never shows the sample. A bot check ("Just a moment...")
//      counts as "couldn't verify", not as a problem.
// It also opens every tool's home page and flags any that now show a login
// form or send the browser to a login page ("worth a look", lesson 16).
//
// Chrome is driven through its built-in DevTools protocol over Node's own
// WebSocket, so there are no dependencies. If Chrome won't start, the check
// falls back to the address check alone and says so in the report.
// Writes lookup-report.md and lookup-summary.env.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fillTemplate, lookupSpec, detect } from "../../lookup.js";

// Safe, public sample indicators. Nothing here is private or sensitive:
// Google's DNS server, google.com, the EICAR antivirus test file's hashes, Google's network (AS15169)
// and a public ATT&CK technique.
export const SAMPLES = {
  ip: { type: "ipv4", value: "8.8.8.8" },
  domain: { type: "domain", value: "google.com" },
  url: { type: "url", value: "https://www.google.com/" },
  email: { type: "email", value: "test@example.com" },
  cve: { type: "cve", value: "CVE-2021-44228" },
  asn: { type: "asn", value: "AS15169" },             // Google's network
  attack: { type: "attack", value: "T1059.001" },     // ATT&CK: PowerShell
  hash: [
    { type: "sha256", value: "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f" },
    { type: "md5", value: "44d88612fea8a8f36de82e1278abb02f" },
    { type: "sha1", value: "3395856ce81f2b7382dee72602f798b642f14140" },
  ],
};

// fillTemplate, lookupSpec and detect come from lookup.js, the same file the site uses.
export { fillTemplate };

// Sanity check: every sample must be recognised by the site as the type it claims to be.
for (const s of Object.values(SAMPLES).flat()) {
  const hit = detect(s.value);
  if (!hit || hit.type !== s.type) throw new Error(`Sample ${s.value} is detected as ${hit ? hit.type : "nothing"}, not ${s.type}`);
}

// Every lookup button in tools.json, filled with a sample indicator.
export function lookupsToCheck(data) {
  const out = [];
  for (const t of data.tools) {
    for (const [kind, raw] of Object.entries(t.lookups || {})) {
      const spec = lookupSpec(raw);
      if (!/\{[a-z0-9]+\}/.test(spec.url)) continue;              // fixed pages (e.g. "paste it in") are covered by the link check
      const samples = kind === "hash" ? SAMPLES.hash : [SAMPLES[kind]];
      const sample = samples.find(s => !spec.only || spec.only.includes(s.type));
      if (!sample) continue;
      out.push({ tool: t.name, id: t.id, kind, sample: sample.value, template: spec.url, url: fillTemplate(spec.url, sample.value, sample.type) });
    }
  }
  return out;
}

// Every tool's home page (the card's Open button), read in the browser only.
export function homesToCheck(data) {
  return data.tools.map(t => ({ tool: t.name, id: t.id, kind: "home", sample: "", template: t.url, url: t.url }));
}

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const host = u => new URL(u).hostname.replace(/^www\./, "");
// "search.censys.io" and "accounts.censys.io" are the same site. Handles co.uk-style endings too.
const site = u => { const p = host(u).split("."); return p.slice(p.length > 2 && /^(co|com|net|org|gov|ac|edu)$/.test(p[p.length - 2]) ? -3 : -2).join("."); };
const path = u => new URL(u).pathname.replace(/\/+$/, "") || "/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LOGIN_PATH = /\/(login|log-in|signin|sign-in|signup|sign-up|auth|register)\b/i;

async function fetchOnce(url) {
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(25000), headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8" } });
    res.body?.cancel().catch(() => {});
    return { status: res.status, finalUrl: res.url };
  } catch (err) {
    const code = err.cause?.code || err.name || "error";
    return { status: 0, error: code === "TimeoutError" ? "timed out" : code };
  }
}

// Step 1: the address. Levels: broken, changed (probably changed), blocked (couldn't verify), ok.
export function classify(item, r) {
  if (r.status === 0) return { level: "broken", reason: `No response (${r.error})` };
  if ([404, 410].includes(r.status)) return { level: "broken", reason: `HTTP ${r.status}: the search address no longer exists` };
  if ([401, 403, 429, 503].includes(r.status)) return { level: "blocked", reason: `HTTP ${r.status}: blocks automated checks` };
  if (r.status >= 400) return { level: "broken", reason: `HTTP ${r.status}` };
  if (r.finalUrl) {
    if (site(r.finalUrl) !== site(item.url))
      return { level: "changed", reason: `Now redirects to another site: ${r.finalUrl}` };
    if (LOGIN_PATH.test(new URL(r.finalUrl).pathname))
      return { level: "changed", reason: `Now redirects to a login or sign-up page: ${r.finalUrl}` };
    if (path(r.finalUrl) === "/" && path(item.url) !== "/" && !new URL(r.finalUrl).search && !new URL(r.finalUrl).hash)
      return { level: "changed", reason: `Now redirects to the home page, so the search address has probably changed` };
  }
  return { level: "ok", reason: `HTTP ${r.status}` };
}

// Step 2: the page, as a browser shows it. All phrases are matched in lower case
// against the visible text only (hidden menus, scripts and the page title don't count).

// Bot checks: the robot can't get past these, which says nothing about the lookup.
export const BOT_PHRASES = ["just a moment", "verifying you are human", "verify you are human", "checking your browser",
  "checking if the site connection is secure", "attention required", "enable javascript and cookies to continue",
  "are you a robot", "complete the captcha", "access denied", "request blocked", "ddos protection by"];
// Error pages and refused searches (Joe Sandbox showed "No valid query" on 24 Nov).
export const ERROR_PHRASES = ["no valid query", "invalid query", "invalid search", "page not found", "404 not found",
  "error 404", "something went wrong", "an error occurred", "internal server error", "bad request"];
// Sign-in walls (Hybrid Analysis showed an empty search with a sign-up panel on 24 Nov).
// Only phrases that ask for an account before showing something: a plain "Sign in"
// link in a menu is on almost every site and is not a wall.
export const GATE_PHRASES = ["log in to", "login to", "sign in to", "sign up to", "sign up for free to", "create a free account",
  "create an account to", "register to", "register for free to", "please log in", "please login", "please sign in",
  "you must be logged in", "you need to be logged in", "must be signed in", "login required", "log in required",
  "sign-in required", "sign in required", "requires an account", "free account required", "members only",
  "subscribe to view", "subscribe to see", "upgrade to view", "upgrade to see", "upgrade your plan",
  "available to registered users"];

// Does the page's visible text show the sample? Ignores case and defanged dots.
// A link may be shown as just its host; a CVE as "2021-44228" (Exploit-DB); a long
// hash may be shortened, so its first 16 characters count.
export function showsSample(text, sample) {
  if (!sample) return false;
  const t = String(text).toLowerCase().replace(/\[\.\]|\(\.\)|\{\.\}/g, ".");
  const s = sample.toLowerCase(), variants = [s];
  if (/^https?:\/\//.test(s)) { const h = new URL(s).hostname; variants.push(h, h.replace(/^www\./, "")); }
  if (/^cve-\d{4}-\d+$/.test(s)) variants.push(s.slice(4));
  if (/^[0-9a-f]{32,}$/.test(s)) variants.push(s.slice(0, 16));
  return variants.some(v => t.includes(v));
}

const found = (text, list) => list.find(p => text.includes(p));
const quote = p => `"${p.charAt(0).toUpperCase()}${p.slice(1)}"`;
const short = s => s.length > 20 ? `${s.slice(0, 12)}…` : s;                  // hashes are long

// The verdict on one page read in the browser. `page` is { text, title, finalUrl, password }
// or { error }. Returns { level, reason }; levels as classify(), plus "look" (worth a look),
// which is listed in the report but doesn't open the issue by itself.
export function readPage(item, page) {
  if (!page || page.error) return { level: "blocked", reason: `Couldn't open it in a browser (${page?.error || "no page"})` };
  const text = String(page.text || "").toLowerCase(), title = String(page.title || "").toLowerCase();
  const bot = found(text, BOT_PHRASES) || found(title, BOT_PHRASES);
  if (bot && text.length < 3000) return { level: "blocked", reason: `Shows a bot check in a browser (${quote(bot)})` };
  const home = item.kind === "home";

  if (page.finalUrl && /^https?:/.test(page.finalUrl)) {
    const moved = classify(item, { status: 200, finalUrl: page.finalUrl });
    if (moved.level !== "ok") {
      const reason = moved.reason.replace(/^Now redirects/, "In a browser it moves");
      return { level: home ? "look" : "changed", reason: home ? reason.replace(", so the search address has probably changed", "") : reason };
    }
  }
  if (home) return page.password ? { level: "look", reason: "The home page shows a login form: check the tool still works without an account" } : { level: "ok", reason: "Home page shows no login form" };

  const shown = showsSample(page.text, item.sample);
  const err = found(text, ERROR_PHRASES), gate = found(text, GATE_PHRASES);
  if (!shown && err) return { level: "changed", reason: `The page says ${quote(err)} and doesn't show ${short(item.sample)}` };
  if (!shown && (gate || page.password)) return { level: "changed", reason: `The page asks to sign in or create an account (${gate ? quote(gate) : "a login form"}) and doesn't show ${short(item.sample)}` };
  if (!shown) return { level: "look", reason: `The page never shows ${short(item.sample)}: the search may have changed, or the results load too slowly to check` };
  if (gate || page.password) return { level: "look", reason: `Shows ${short(item.sample)}, but also asks to sign in (${gate ? quote(gate) : "a login form"}): check the results show signed out` };
  return { level: "ok", reason: `Shows ${short(item.sample)}` };
}

// What the robot reads from each page, run inside the page: the visible text (including
// open shadow roots and same-site frames, skipping anything hidden), the final address,
// whether a password box is visible, and whether loading has finished.
const EXTRACT = `(() => {
  const skip = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "SVG"]);
  const out = []; let password = false, n = 0;
  const walk = node => {
    if (++n > 150000) return;
    if (node.nodeType === 3) { out.push(node.nodeValue); return; }
    if (node.nodeType === 1) {
      if (skip.has(node.tagName.toUpperCase())) return;
      const cs = getComputedStyle(node);
      if (cs.display === "none") return;
      if (node.tagName === "INPUT" && node.type === "password" && cs.visibility !== "hidden" && node.getClientRects().length) password = true;
      if (node.shadowRoot) walk(node.shadowRoot);
      if (node.tagName === "IFRAME") { try { if (node.contentDocument && node.contentDocument.body) walk(node.contentDocument.body); } catch (e) {} }
    }
    for (const c of node.childNodes) walk(c);
  };
  if (document.body) walk(document.body);
  return { finalUrl: location.href, title: document.title, ready: document.readyState === "complete", password,
           text: out.join(" ").replace(/\\s+/g, " ").trim().slice(0, 400000) };
})()`;

// A headless Chrome, driven over the DevTools protocol. One browser, one tab per page.
export async function launchBrowser({ bin = process.env.CHROME_BIN || "google-chrome", sandbox = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "lookup-check-"));
  const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, `--user-agent=${UA}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-networking",
    "--disable-component-update", "--mute-audio", "--hide-scrollbars", "--blink-settings=imagesEnabled=false",
    "--window-size=1280,900", ...(sandbox ? [] : ["--no-sandbox"]), "about:blank"];
  const proc = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
  const cleanup = () => { try { proc.kill("SIGKILL"); } catch {} try { rmSync(dir, { recursive: true, force: true }); } catch {} };
  let wsUrl;
  try {
    wsUrl = await new Promise((resolve, reject) => {
      let buf = "", done = false;
      const t = setTimeout(() => reject(new Error("Chrome didn't start within 20 seconds")), 20000);
      proc.on("error", e => { clearTimeout(t); reject(e); });
      proc.on("exit", code => { clearTimeout(t); if (!done) reject(new Error(`Chrome stopped straight away (exit code ${code})`)); });
      proc.stderr.on("data", d => {
        if (done) return;
        buf = (buf + d).slice(-20000);
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { done = true; clearTimeout(t); resolve(m[1]); }
      });
    });
  } catch (e) { cleanup(); throw e; }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("Couldn't connect to Chrome")); });
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method === "Page.javascriptDialogOpening" && msg.sessionId) {
      send("Page.handleJavaScriptDialog", { accept: false }, msg.sessionId).catch(() => {});   // never let an alert() stall a page
    }
  };
  ws.onclose = () => { for (const { reject } of pending.values()) reject(new Error("Chrome closed")); pending.clear(); };
  function send(method, params = {}, sessionId) {
    if (ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error("Chrome closed"));
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  }
  await send("Browser.setDownloadBehavior", { behavior: "deny" }).catch(() => {});     // a lookup never downloads anything

  async function snapshot(sessionId) {
    try {
      const r = await send("Runtime.evaluate", { expression: EXTRACT, returnByValue: true, timeout: 5000 }, sessionId);
      return r.exceptionDetails ? null : r.result.value;
    } catch { return null; }                                                       // mid-navigation: try again next round
  }

  // Open one page and read it. Waits for the page's own code, up to maxWait: stops early once
  // loading has finished and either the sample shows (lookups) or minWait has passed (home pages).
  async function readOnce(url, { sample = "", maxWait = 12000, minWait = 3000 } = {}) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    try {
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      await send("Page.enable", {}, sessionId);
      const nav = await send("Page.navigate", { url }, sessionId);
      if (nav.errorText) return { error: nav.errorText };
      const start = Date.now();
      let page = null;
      for (;;) {
        await sleep(1000);
        page = (await snapshot(sessionId)) || page;
        const waited = Date.now() - start;
        if (page && page.ready && (sample ? showsSample(page.text, sample) : waited >= minWait)) break;
        if (waited >= maxWait) break;
      }
      return page || { error: "the page never finished loading" };
    } finally {
      send("Target.closeTarget", { targetId }).catch(() => {});
    }
  }
  // A hard limit per page, so one stuck site can't hold up the run.
  async function read(url, opts) {
    let timer;
    const limit = new Promise(r => { timer = setTimeout(() => r({ error: "timed out" }), (opts?.maxWait || 12000) + 20000); });
    try { return await Promise.race([readOnce(url, opts).catch(e => ({ error: e.message })), limit]); }
    finally { clearTimeout(timer); }
  }

  async function close() {
    await send("Browser.close").catch(() => {});
    try { ws.close(); } catch {}
    await sleep(300);
    cleanup();
  }
  return { read, close };
}

// A tiny local page whose text is written by JavaScript after a short delay: proves the
// browser runs page code before any real page is judged.
export const SELF_TEST_URL = "data:text/html," + encodeURIComponent('<body><p id="x">waiting</p><script>setTimeout(() => { x.textContent = "self" + "-test-ok"; }, 300)</script></body>');

// Start Chrome and check it works; try without the sandbox only if it won't start with it
// (GitHub's Ubuntu 24.04 runners can refuse the sandbox). Never throws.
export async function startBrowser(opts = {}) {
  let last = "";
  for (const sandbox of [true, false]) {
    let b = null;
    try {
      b = await launchBrowser({ ...opts, sandbox });
      const p = await b.read(SELF_TEST_URL, { sample: "self-test-ok", maxWait: 8000 });
      if (p && !p.error && showsSample(p.text, "self-test-ok"))
        return { browser: b, note: sandbox ? "" : "Chrome ran without its sandbox this time (it wouldn't start with it)." };
      last = p?.error || "the test page's script didn't run";
    } catch (e) { last = e.message; }
    await b?.close().catch(() => {});
  }
  return { browser: null, note: `Pages weren't read in a browser this time, only their addresses were checked: ${last}.` };
}

// One lookup or home page: the address first (lookups only), then the page in the browser.
export async function checkItem(item, browser) {
  let c = null;
  if (item.kind !== "home") {
    let r = await fetchOnce(item.url);
    c = classify(item, r);
    if (c.level === "broken") { await sleep(5000); r = await fetchOnce(item.url); c = classify(item, r); }
    if (c.level === "broken" || !browser) return robotsGetLogin(item, c);
  }
  const page = await browser.read(item.url, item.kind === "home" ? { maxWait: 10000, minWait: 3000 } : { sample: item.sample, maxWait: 12000 });
  const v = readPage(item, page);
  // The plain request was sent to a login page, the home page or another site. Some sites do that
  // to robots only (LeakIX, 6 Dec), so the real browser has the last word: if it shows the sample, it's fine.
  if (c && c.level === "changed")
    return v.level === "ok" ? { ...item, level: "ok", reason: `${v.reason} in a browser (plain requests are sent elsewhere)` } : robotsGetLogin(item, c);
  // The address answered but the browser couldn't load or got a bot check: keep what we know.
  if (c && v.level === "blocked") return { ...item, level: c.level === "ok" ? "blocked" : c.level, reason: c.level === "ok" ? `${c.reason}, but ${v.reason.charAt(0).toLowerCase()}${v.reason.slice(1)}` : c.reason };
  return { ...item, ...v };
}

// Sites that send robots (even the headless browser) to a login page although people get results
// signed out, checked by hand. Only used when both checks land on the login page: the lookup is then
// "couldn't verify", with this note, instead of opening the issue every month. Re-check at each review.
export const ROBOTS_GET_LOGIN = {
  leakix: "LeakIX sends robots to its login page; the host page worked signed out when checked by hand on 6 Dec 2026",
};

export function robotsGetLogin(item, c) {
  const note = ROBOTS_GET_LOGIN[item.id];
  if (note && c.level === "changed" && /login|sign-up|sign in/i.test(c.reason)) return { ...item, level: "blocked", reason: `${c.reason} (${note})` };
  return { ...item, ...c };
}

export function report(results, runUrl = "", note = "") {
  const sorted = rows => rows.sort((a, b) => a.tool.localeCompare(b.tool) || a.kind.localeCompare(b.kind));
  const lookups = results.filter(r => r.kind !== "home"), homes = results.filter(r => r.kind === "home");
  const by = (rows, lvl) => sorted(rows.filter(r => r.level === lvl));
  const broken = by(lookups, "broken"), changed = by(lookups, "changed"), blocked = by(lookups, "blocked"), ok = by(lookups, "ok");
  const look = [...by(lookups, "look"), ...by(homes, "look")], homesBlocked = by(homes, "blocked");
  const clean = s => String(s).replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
  const tested = r => r.kind === "home" ? `[home page](${r.url})` : `[${clean(r.sample.length > 20 ? r.sample.slice(0, 12) + "…" : r.sample)}](${r.url})`;
  const table = rows => ["| Tool | Lookup | Tested with | Result |", "|---|---|---|---|",
    ...rows.map(r => `| ${clean(r.tool)} | ${r.kind === "home" ? "home page" : r.kind} | ${tested(r)} | ${clean(r.reason)} |`)].join("\n");
  let md = `Monthly check of **${lookups.length} lookup buttons** on ${new Date().toISOString().slice(0, 10)}, each tested with a harmless sample indicator`;
  md += homes.length ? `, and of **${homes.length} home pages**. Pages are opened in a browser and their text is read.\n\n` : `.\n\n`;
  md += `**${broken.length} broken**, **${changed.length} probably changed**, ${look.length} worth a look, ${blocked.length + homesBlocked.length} couldn't be verified, ${ok.length} OK.\n\n`;
  if (note) md += `> ${note}\n\n`;
  if (broken.length) md += `## Broken\nThese return an error or don't respond. Click the sample link to see for yourself. If the service has changed its search address, update the lookup in \`tools.json\`. If the tool no longer offers that search, remove the lookup.\n\n${table(broken)}\n\n`;
  if (changed.length) md += `## Probably changed\nThese now land somewhere unexpected (the home page, a login page, another site), or the page shows an error or a sign-in wall instead of the sample. Click the sample link in a private window and check the results page still shows the indicator.\n\n${table(changed)}\n\n`;
  if (look.length) md += `## Worth a look\nNot clearly broken, so these don't open this issue on their own: a page that never showed the sample (often results that load slowly), or one that shows it but also asks to sign in, or a home page with a login form. Check them signed out at the next review.\n\n${table(look)}\n\n`;
  if (blocked.length || homesBlocked.length) md += `<details><summary>${blocked.length + homesBlocked.length} couldn't be verified (they block automated checks)</summary>\n\n${table([...blocked, ...homesBlocked])}\n\n</details>\n\n`;
  md += `This issue is updated by the monthly lookup check and closes itself when nothing is broken or changed.${runUrl ? ` [View this run](${runUrl}).` : ""}\n`;
  return { md, broken: broken.length, changed: changed.length, look: look.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const data = JSON.parse(readFileSync("tools.json", "utf8"));
  const lookups = lookupsToCheck(data);
  if (!lookups.length) { console.error("No lookups found in tools.json"); process.exit(1); }
  const { browser, note } = await startBrowser();
  console.log(browser ? `Chrome is running${note ? ` (${note})` : ""}; pages will be read in it.` : note);
  const items = [...lookups, ...(browser ? homesToCheck(data) : [])];
  const results = [], queue = [...items];
  // A few at a time, and never more than 2 at once on the same site.
  const busy = new Map();
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const i = queue.findIndex(x => (busy.get(host(x.url)) || 0) < 2);
      if (i === -1) { await sleep(200); continue; }
      const item = queue.splice(i, 1)[0], h = host(item.url);
      busy.set(h, (busy.get(h) || 0) + 1);
      try {
        const r = await checkItem(item, browser);
        console.log(`${r.level.padEnd(8)} ${r.tool} (${r.kind}) — ${r.reason}`);
        results.push(r);
      } finally { busy.set(h, busy.get(h) - 1); }
    }
  }));
  await browser?.close();
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";
  const { md, broken, changed, look } = report(results, runUrl, note);
  writeFileSync("lookup-report.md", md);
  writeFileSync("lookup-summary.env", `PROBLEMS=${broken + changed}\nBROKEN=${broken}\nCHANGED=${changed}\nLOOK=${look}\n`);
  console.log(`\n${broken} broken, ${changed} changed, ${look} worth a look, ${results.length - broken - changed - look} fine or unverifiable`);
}
