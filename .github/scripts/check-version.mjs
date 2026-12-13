// The file-version rule (index.html's comment, page 00 of the docs):
//  1. All 6 versioned links carry the same 8-digit ?v= number: fonts/fonts.css, styles.css,
//     theme.js and app.js in index.html, the lookup.js import in app.js and the tlds.js
//     import in lookup.js.
//  2. A pull request that changes a code file (app.js, lookup.js, tlds.js, styles.css,
//     theme.js, fonts/fonts.css) must give them a new number, so browsers never mix old
//     and new files after a deploy.
// Validate runs this on every pull request (rule 2 against the PR's base) and on its
// other runs (rule 1 only). No dependencies.
//
//   node .github/scripts/check-version.mjs            rule 1
//   node .github/scripts/check-version.mjs HEAD^1     rules 1 and 2, comparing with HEAD^1

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSIONED_FILES } from "./update-tlds.mjs";

export const CODE_FILES = ["app.js", "lookup.js", "tlds.js", "styles.css", "theme.js", "fonts/fonts.css"];
// Which file links to which, with a version number.
export const EXPECTED_LINKS = [
  ["index.html", "fonts/fonts.css"], ["index.html", "styles.css"], ["index.html", "theme.js"], ["index.html", "app.js"],
  ["app.js", "lookup.js"], ["lookup.js", "tlds.js"],
];

// Every "<file>?v=<value>" in the given files: [{ in, to, v }].
export function versionLinks(files) {
  const out = [];
  for (const [name, text] of Object.entries(files)) {
    for (const m of text.matchAll(/["'(]\.?\/?([\w./-]+\.(?:js|css))\?v=([^"'\s)&#]*)/g)) out.push({ in: name, to: m[1], v: m[2] });
  }
  return out;
}

// Rule 1. Returns { version, errors }.
export function checkConsistent(files) {
  const links = versionLinks(files), errors = [];
  for (const [from, to] of EXPECTED_LINKS) {
    if (!links.some(l => l.in === from && l.to === to)) errors.push(`${from} has no ?v= on its link to ${to}.`);
  }
  for (const l of links) if (!/^\d{8}$/.test(l.v)) errors.push(`${l.in}: ${l.to}?v=${l.v} isn't an 8-digit number.`);
  const values = [...new Set(links.map(l => l.v))];
  if (values.length > 1) errors.push(`The ?v= numbers don't match: ${links.map(l => `${l.in} → ${l.to}?v=${l.v}`).join(", ")}. Set one number on all of them.`);
  return { version: values.length === 1 ? values[0] : null, errors };
}

// Rule 2. changed: file paths changed by the PR; oldVersion: the base's number.
export function checkBumped(changed, oldVersion, newVersion) {
  const code = changed.filter(f => CODE_FILES.includes(f));
  if (!code.length || !oldVersion || !newVersion) return [];
  if (oldVersion === newVersion) return [`${code.join(", ")} changed but ?v= is still ${newVersion}. Set a new 8-digit number on all 6 versioned links (if today's date is taken, use the next unused number).`];
  return [];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = new URL("../../", import.meta.url);
  const read = f => readFileSync(new URL(f, root), "utf8");
  const files = Object.fromEntries(VERSIONED_FILES.map(f => [f, read(f)]));
  const { version, errors } = checkConsistent(files);
  const base = process.argv[2];
  if (base && version) {
    const git = (...a) => execFileSync("git", a, { cwd: fileURLToPath(root), encoding: "utf8" });
    const changed = git("diff", "--name-only", base, "HEAD").split("\n").filter(Boolean);
    const old = checkConsistent(Object.fromEntries(VERSIONED_FILES.map(f => [f, git("show", `${base}:${f}`)]))).version;
    errors.push(...checkBumped(changed, old, version));
    if (!errors.length) console.log(changed.some(f => CODE_FILES.includes(f)) ? `Code files changed; ?v= went from ${old} to ${version}.` : "No code files changed.");
  }
  if (errors.length) {
    for (const e of errors) console.log(`::error::${e}`);
    process.exit(1);
  }
  console.log(`✓ File versions: all 6 links use ?v=${version}.`);
}
