// Monthly refresh of tlds.js, the list of public domain endings the lookup box uses
// to spot internal names (dc01.corp.local) and file names (invoice.pdf).
//
// Compares tlds.js with IANA's official list of top-level domains. If IANA has
// endings we don't, adds them, sets TLDS_UPDATED, bumps the ?v= file versions
// (so browsers fetch the new list), and writes tlds-summary.env and tlds-pr.md for
// the workflow, which runs the checks and opens a pull request.
//
// Endings are only ever added. One that IANA retires stays listed, so names on it
// keep their lookups (a retired ending can't be an internal name).
//
// Usage: node .github/scripts/update-tlds.mjs             (downloads IANA's list)
//        node .github/scripts/update-tlds.mjs <file.txt>  (uses a saved copy, for testing)
// No dependencies.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const IANA_URL = "https://data.iana.org/TLD/tlds-alpha-by-domain.txt";
const ROOT = new URL("../../", import.meta.url);
// Files whose ?v= numbers are bumped together (the rule in index.html's comment).
export const VERSIONED_FILES = ["index.html", "app.js", "lookup.js"];

// IANA's file: a "# Version 2026113000, Last Updated …" line, then one ending per line in capitals.
export function parseIana(text) {
  const version = (text.match(/^#\s*Version\s+(\d+)/m) || [])[1] || "unknown";
  const endings = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const t = line.toLowerCase();
    if (!/^[a-z0-9-]+$/.test(t)) throw new Error(`Unexpected line in IANA's list: "${line.slice(0, 60)}"`);
    endings.push(t);
  }
  // Guard against a half-downloaded or replaced page: the real list has well over a thousand.
  if (endings.length < 1000 || !endings.includes("com") || !endings.includes("au")) {
    throw new Error(`IANA's list looks wrong (${endings.length} endings), so nothing was changed.`);
  }
  return { version, endings };
}

// The new list: everything we have plus anything new from IANA. Never removes.
export function mergeEndings(current, iana) {
  const have = new Set(current);
  const added = [...new Set(iana)].filter(t => !have.has(t)).sort();
  const retired = [...have].filter(t => !iana.includes(t)).sort();   // reported only
  return { list: [...new Set([...current, ...added])].sort(), added, retired };
}

// tlds.js, written the same way every time.
export function renderTlds(list, updated, note) {
  const sorted = [...new Set(list)].sort();
  const lines = [];
  for (let i = 0; i < sorted.length; i += 16) lines.push(sorted.slice(i, i + 16).join(" "));
  return `// Public domain endings (top-level domains), used by lookup.js. A name whose ending
// isn't listed here (dc01.corp.local, printer.lan, invoice.pdf) is treated as internal
// or not a web address, and gets a warning instead of lookup buttons.
//
// First built 30 Nov 2026 from two copies of IANA's root zone list (the Public Suffix
// List and the npm package "tlds"). Kept up to date from IANA's own list
// (data.iana.org/TLD/tlds-alpha-by-domain.txt) by the monthly "Update domain endings"
// robot (.github/scripts/update-tlds.mjs). Endings are only ever added: one that IANA
// retires stays listed, so its names keep their lookups. Internationalised endings are
// in their xn-- form. "onion" is kept so Tor names still get domain lookups.
// ${note}
// Data only: no code. Don't edit by hand.

export const TLDS_UPDATED = "${updated}";

export const TLDS = new Set(\`
${lines.join("\n")}
\`.trim().split(/\\s+/));
`;
}

// The new ?v= number: today's date, or the next number if today's (or a later one) is
// already used, because Validate refuses a code change that keeps the old number.
export function nextVersion(today, current) {
  return !/^\d{8}$/.test(current || "") || today > current ? today : String(+current + 1);
}

// Set every ?v=YYYYMMDD in a file to the new version.
export function bumpVersions(text, version) {
  return text.replace(/\?v=\d{8}\b/g, `?v=${version}`);
}

async function download() {
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(IANA_URL, { signal: AbortSignal.timeout(30000), headers: { "User-Agent": "SpotLight update-tlds (github.com/Tatey6/OSINT---Cyber-Tools)" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt === 1) await new Promise(r => setTimeout(r, 10000));
    }
  }
  throw new Error(`Couldn't download IANA's list from ${IANA_URL}: ${lastErr.message}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = process.argv[2] ? readFileSync(process.argv[2], "utf8") : await download();
  const { version, endings } = parseIana(text);
  const { TLDS } = await import(new URL("tlds.js", ROOT));
  const { list, added, retired } = mergeEndings([...TLDS], endings);
  console.log(`IANA list version ${version}: ${endings.length} endings. tlds.js: ${TLDS.size}. New: ${added.length}.`);
  if (retired.length) console.log(`Listed by us but not by IANA (kept on purpose): ${retired.join(" ")}`);

  if (!added.length) {
    writeFileSync("tlds-summary.env", `ADDED=0\nVERSION=${version}\n`);
    console.log("No new endings; nothing changed.");
  } else {
    const today = new Date().toISOString().slice(0, 10);
    const note = `Last change: ${today}, from IANA list version ${version} (${added.length} added).`;
    writeFileSync(new URL("tlds.js", ROOT), renderTlds(list, today, note));
    const current = (readFileSync(new URL("index.html", ROOT), "utf8").match(/\?v=(\d{8})\b/) || [])[1];
    const v = nextVersion(today.replace(/-/g, ""), current);
    for (const f of VERSIONED_FILES) {
      const path = new URL(f, ROOT);
      writeFileSync(path, bumpVersions(readFileSync(path, "utf8"), v));
    }
    writeFileSync("tlds-summary.env", `ADDED=${added.length}\nVERSION=${version}\n`);
    writeFileSync("tlds-pr.md", [
      `IANA's list of top-level domains (version ${version}) has **${added.length} new ending${added.length === 1 ? "" : "s"}** that \`tlds.js\` doesn't have yet:`,
      "",
      added.map(t => `\`${t}\``).join(", "),
      "",
      `Until this is merged, names ending in ${added.length === 1 ? "it get" : "these get"} the "not public" warning in the lookup box instead of lookup buttons.`,
      "",
      "## What changed",
      `- \`tlds.js\`: ${added.length} ending${added.length === 1 ? "" : "s"} added (now ${list.length}); \`TLDS_UPDATED\` set to ${today}. Nothing removed.`,
      `- \`?v=\` set to \`${v}\` in ${VERSIONED_FILES.map(f => `\`${f}\``).join(", ")}, so browsers fetch the new list.`,
      "",
      "## Checked before opening this pull request",
      "- The validator passed, and the lookup tests passed (`node --test \".github/tests/*.test.mjs\"`).",
      "",
      "## To do",
      "Check **Validate** is green, then **Merge pull request**. Undo: **Revert** on this page.",
      retired.length ? `\n<details><summary>${retired.length} listed by us but not by IANA (kept on purpose)</summary>\n\n${retired.map(t => `\`${t}\``).join(", ")}\n\n</details>` : "",
      "",
      "Opened by the monthly **Update domain endings** robot (`.github/workflows/update-tlds.yml`).",
    ].join("\n"));
    console.log(`Added: ${added.join(" ")}`);
  }
}
