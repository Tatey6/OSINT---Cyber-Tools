// Tests for the monthly Lookup check robot (.github/scripts/check-lookups.mjs).
// Run in the repo folder:   node --test ".github/tests/*.test.mjs"
//
// The last group opens made-up local pages in headless Chrome, the way the robot
// does. It's skipped unless asked for, so Validate stays quick:
//   RUN_BROWSER_TESTS=1 node --test .github/tests/check-lookups.test.mjs

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { lookupsToCheck, homesToCheck, classify, showsSample, readPage, report, startBrowser, checkItem, robotsGetLogin, ROBOTS_GET_LOGIN, SAMPLES } from "../scripts/check-lookups.mjs";

const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
const item = (over = {}) => ({ tool: "Example", id: "example", kind: "ip", sample: "8.8.8.8", url: "https://lookup.example.com/ip/8.8.8.8", ...over });
const page = (text, over = {}) => ({ text, title: "", finalUrl: "", password: false, ready: true, ...over });

describe("what gets checked", () => {
  test("every lookup in tools.json gets a sample and a complete https address", () => {
    const items = lookupsToCheck(data);
    assert.ok(items.length > 50, `only ${items.length} lookups`);
    for (const i of items) {
      assert.ok(i.sample, `${i.id} ${i.kind} has no sample`);
      assert.match(i.url, /^https:\/\//, `${i.id} ${i.kind}`);
      assert.doesNotMatch(i.url, /\{[a-z0-9]+\}/, `${i.id} ${i.kind} still has a placeholder`);
    }
  });
  test("every tool's home page is read too", () => {
    const homes = homesToCheck(data);
    assert.equal(homes.length, data.tools.length);
    assert.ok(homes.every(h => h.kind === "home" && h.url === data.tools.find(t => t.id === h.id).url));
  });
});

describe("classify (the address)", () => {
  test("gone, blocked and fine", () => {
    assert.equal(classify(item(), { status: 404 }).level, "broken");
    assert.equal(classify(item(), { status: 0, error: "timed out" }).level, "broken");
    assert.equal(classify(item(), { status: 403 }).level, "blocked");
    assert.equal(classify(item(), { status: 200, finalUrl: item().url }).level, "ok");
  });
  test("moved to another site, a login page or the home page", () => {
    assert.equal(classify(item(), { status: 200, finalUrl: "https://other.example.net/ip/8.8.8.8" }).level, "changed");
    assert.equal(classify(item(), { status: 200, finalUrl: "https://lookup.example.com/login?next=/ip" }).level, "changed");
    assert.equal(classify(item(), { status: 200, finalUrl: "https://lookup.example.com/" }).level, "changed");
    // A sub-site of the same site isn't "another site" (search.censys.io vs accounts.censys.io).
    assert.equal(classify(item(), { status: 200, finalUrl: "https://www.lookup.example.com/ip/8.8.8.8" }).level, "ok");
  });
});

describe("showsSample", () => {
  test("finds the sample in any case, and when defanged", () => {
    assert.ok(showsSample("Results for 8.8.8.8 — AS15169", "8.8.8.8"));
    assert.ok(showsSample("Host 8[.]8[.]8[.]8", "8.8.8.8"));
    assert.ok(showsSample("CVE-2021-44228 Log4Shell", "cve-2021-44228"));
    assert.ok(showsSample("SHA256 275A021BBFB6489E54D471899F7DB9D1663FC695EC2FE2A2C4538AABF651FD0F", SAMPLES.hash[0].value));
  });
  test("accepts the usual short forms", () => {
    assert.ok(showsSample("Report for www.google.com", "https://www.google.com/"));
    assert.ok(showsSample("google.com was first seen…", "https://www.google.com/"));
    assert.ok(showsSample("CVE: 2021-44228 (Exploit-DB style)", "CVE-2021-44228"));
    assert.ok(showsSample("File 275a021bbfb6489e… (shortened)", SAMPLES.hash[0].value));
  });
  test("a page without it", () => {
    assert.ok(!showsSample("Search IPs, domains and hashes", "8.8.8.8"));
    assert.ok(!showsSample("18.8.8.9", "8.8.8.8"));
    assert.ok(!showsSample("anything", ""));
  });
});

describe("readPage (the page in a browser)", () => {
  test("a results page that shows the sample is OK, even with a Sign in link in the menu", () => {
    assert.equal(readPage(item(), page("Home Sign in Sign up 8.8.8.8 Google LLC, US")).level, "ok");
  });
  test("24 Nov, Joe Sandbox: 'No valid query' is probably changed", () => {
    const v = readPage(item({ kind: "hash", sample: SAMPLES.hash[0].value }), page("Search Sign in No valid query"));
    assert.equal(v.level, "changed");
    assert.match(v.reason, /No valid query/);
  });
  test("24 Nov, Hybrid Analysis: an empty search with a sign-up panel is probably changed", () => {
    const v = readPage(item({ kind: "hash", sample: SAMPLES.hash[0].value }), page("Search results Sign up for free to see more Create a free account"));
    assert.equal(v.level, "changed");
    assert.match(v.reason, /sign in or create an account/);
  });
  test("a login form instead of results is probably changed", () => {
    assert.equal(readPage(item(), page("Email Password Forgot password?", { password: true })).level, "changed");
  });
  test("24 Nov, Censys and GreyNoise: moving to another site or the home page in the browser is probably changed", () => {
    assert.match(readPage(item(), page("Welcome", { finalUrl: "https://platform.other.example.net/" })).reason, /another site/);
    const v = readPage(item(), page("Welcome", { finalUrl: "https://lookup.example.com/" }));
    assert.equal(v.level, "changed");
    assert.match(v.reason, /home page/);
    assert.equal(readPage(item(), page("Sign in", { finalUrl: "https://lookup.example.com/signin" })).level, "changed");
  });
  test("a page that never shows the sample is worth a look, not an alarm", () => {
    const v = readPage(item(), page("Search IP addresses Sign in"));
    assert.equal(v.level, "look");
    assert.match(v.reason, /never shows 8\.8\.8\.8/);
  });
  test("results that also ask to sign in are worth a look", () => {
    assert.equal(readPage(item(), page("8.8.8.8 Log in to see the full report")).level, "look");
  });
  test("a bot check means couldn't verify; a long page that merely mentions one doesn't", () => {
    assert.equal(readPage(item(), page("Checking if the site connection is secure", { title: "Just a moment..." })).level, "blocked");
    assert.equal(readPage(item(), page("8.8.8.8 " + "detail ".repeat(600) + "Access denied for some users")).level, "ok");
  });
  test("a page the browser couldn't open is couldn't verify", () => {
    assert.equal(readPage(item(), { error: "net::ERR_NAME_NOT_RESOLVED" }).level, "blocked");
  });
  test("home pages: only a visible login form or a move is flagged, and only as worth a look", () => {
    const home = item({ kind: "home", sample: "", url: "https://tool.example.com/reports/public" });
    assert.equal(readPage(home, page("Welcome. Sign in. Create a free account to save searches")).level, "ok");
    assert.equal(readPage(home, page("Email Password", { password: true })).level, "look");
    assert.equal(readPage(home, page("Welcome", { finalUrl: "https://tool.example.com/login" })).level, "look");
    assert.doesNotMatch(readPage(home, page("Welcome", { finalUrl: "https://tool.example.com/" })).reason, /search address/);
  });
});

describe("sites that send only robots to a login page (LeakIX, 6 Dec)", () => {
  const login = { level: "changed", reason: "Now redirects to a login or sign-up page: https://leakix.net/auth/login" };
  test("LeakIX's login page is couldn't verify, with the hand-check note", () => {
    const v = robotsGetLogin(item({ id: "leakix", tool: "LeakIX" }), login);
    assert.equal(v.level, "blocked");
    assert.match(v.reason, /checked by hand on 6 Dec 2026/);
  });
  test("any other tool sent to a login page still opens the issue", () => {
    assert.equal(robotsGetLogin(item(), login).level, "changed");
  });
  test("LeakIX moving to another site still opens the issue", () => {
    assert.equal(robotsGetLogin(item({ id: "leakix" }), { level: "changed", reason: "Now redirects to another site: https://x.example.net/" }).level, "changed");
  });
  test("every tool named in the list exists", () => {
    for (const id of Object.keys(ROBOTS_GET_LOGIN)) assert.ok(data.tools.some(t => t.id === id), id);
  });
});

describe("report", () => {
  const rows = [
    { ...item({ tool: "A|B" }), level: "broken", reason: "HTTP 404" },
    { ...item({ tool: "C" }), level: "changed", reason: 'The page says "No valid query"' },
    { ...item({ tool: "D" }), level: "look", reason: "never shows it" },
    { ...item({ tool: "E", kind: "home", sample: "" }), level: "look", reason: "login form" },
    { ...item({ tool: "F", kind: "home", sample: "" }), level: "ok", reason: "fine" },
    { ...item({ tool: "G" }), level: "blocked", reason: "HTTP 403" },
    { ...item({ tool: "H" }), level: "ok", reason: "Shows 8.8.8.8" },
  ];
  test("counts: worth a look never adds to the problems that open the issue", () => {
    const r = report(rows, "", "Chrome ran without its sandbox.");
    assert.deepEqual([r.broken, r.changed, r.look], [1, 1, 2]);
    assert.match(r.md, /\*\*5 lookup buttons\*\*.*\*\*2 home pages\*\*/s);
    assert.match(r.md, /## Broken[\s\S]*## Probably changed[\s\S]*## Worth a look/);
    assert.match(r.md, /> Chrome ran without its sandbox\./);
    assert.match(r.md, /A\\\|B/);                                        // a | in a name can't break the table
    assert.match(r.md, /\| E \| home page \| \[home page\]/);
  });
  test("a backslash in a name or reason can't break the table either (CodeQL alert #5)", () => {
    const r = report([{ ...item({ tool: "C:\\x|y" }), level: "broken", reason: "a\\|b" }]);
    assert.match(r.md, /\| C:\\\\x\\\|y \|/);
    assert.match(r.md, /\| a\\\\\\\|b \|/);
  });
  test("without a browser (no home pages) it reads like before", () => {
    const r = report(rows.filter(x => x.kind !== "home"));
    assert.doesNotMatch(r.md, /home pages/);
  });
});

// Made-up pages, served locally, opened in real headless Chrome through the robot's own code.
const PAGES = {
  "/ok-js": `<nav>Sign in</nav><div id=r>Loading…</div><script>setTimeout(() => r.textContent = "Results for 8.8.8.8: Google LLC", 1500)</script>`,
  "/novalid": `<nav>Sign in</nav><h1>Search</h1><p>No valid query</p>`,
  "/gate": `<h1>Search results</h1><div class=panel>Create a free account to see results</div>`,
  "/gate-with-sample": `<h1>8.8.8.8</h1><p>Log in to see the full report</p>`,
  "/js-login": `<script>location.replace("/login?next=%2Fip")</script>`,
  "/login": `<form><input type=email><input type=password></form>`,
  "/js-home": `<script>location.replace("/")</script>`,
  "/": `<h1>Welcome</h1>`,
  "/empty": `<nav>Sign in</nav><form><input name=q></form>`,
  "/hidden": `<div style="display:none">8.8.8.8</div><p>Nothing here</p>`,
  "/shadow": `<x-result></x-result><script>customElements.define("x-result", class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: "open" }).innerHTML = "<b>8.8.8.8</b> clean"; } })</script>`,
  "/alert": `<script>alert("hello")</script><p>8.8.8.8</p>`,
  "/bot": `<title>Just a moment...</title><p>Checking if the site connection is secure</p>`,
  "/home-login": `<h1>Tool</h1><form><input type=password></form>`,
  "/home-modal": `<h1>Tool</h1><div style="display:none"><input type=password></div>`,
  "/robots-login": `<h1>Host 8.8.8.8</h1>`,
};
const EXPECT = {
  "/ok-js": "ok", "/novalid": "changed", "/gate": "changed", "/gate-with-sample": "look", "/js-login": "changed",
  "/js-home": "changed", "/empty": "look", "/hidden": "look", "/shadow": "ok", "/alert": "ok", "/bot": "blocked",
  "/json": "ok", "/missing": "broken", "/redirect-other": "changed",
  "/robots-login": "ok", "/302-login": "changed",
};

describe("in headless Chrome (RUN_BROWSER_TESTS=1)", { skip: !process.env.RUN_BROWSER_TESTS && "set RUN_BROWSER_TESTS=1 to run" }, () => {
  test("each made-up page gets the right verdict", { timeout: 120000 }, async () => {
    const server = createServer((req, res) => {
      const p = req.url.split("?")[0];
      if (p === "/json") { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"ip":"8.8.8.8","asn":15169}'); }
      // Sends plain requests (no browser navigation headers) to the login page, like LeakIX does to robots.
      if (p === "/robots-login" && req.headers["sec-fetch-dest"] !== "document") { res.writeHead(302, { location: "/login" }); return res.end(); }
      if (p === "/302-login") { res.writeHead(302, { location: "/login" }); return res.end(); }
      if (p === "/redirect-other") { res.writeHead(302, { location: `http://localhost:${server.address().port}/` }); return res.end(); }
      if (!(p in PAGES)) { res.writeHead(404); return res.end("Not found"); }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><head><meta charset=utf-8></head><body>${PAGES[p]}</body></html>`);
    });
    await new Promise(r => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const { browser, note } = await startBrowser();
    try {
      assert.ok(browser, note);
      const got = await Promise.all(Object.keys(EXPECT).map(async p => {
        const r = await checkItem(item({ tool: p, url: base + p }), browser);
        return [p, r.level, r.reason];
      }));
      for (const [p, level, reason] of got) assert.equal(level, EXPECT[p], `${p}: ${reason}`);
      const leakix = await checkItem(item({ id: "leakix", tool: "LeakIX", url: base + "/302-login" }), browser);
      assert.equal(leakix.level, "blocked", leakix.reason);
      const homes = await Promise.all(["/home-login", "/home-modal", "/js-login"].map(p => checkItem(item({ tool: p, kind: "home", sample: "", url: base + p }), browser)));
      assert.deepEqual(homes.map(h => h.level), ["look", "ok", "look"], homes.map(h => h.reason).join(" / "));
    } finally {
      await browser?.close();
      server.closeAllConnections();
      server.close();
    }
  });
});
