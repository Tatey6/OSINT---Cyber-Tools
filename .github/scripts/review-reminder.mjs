// Quarterly review robot (improvement list item 10).
// Lists the tools whose OPSEC review is due (never reviewed, or last reviewed 90+ days ago), possible
// mislabels found by simple word checks, and the other things to re-check by hand. The workflow turns
// that into one "Quarterly review" issue with a checkbox per tool. Review dates live in tools.json
// ("reviewed"); after a review, Claude sets them for the ticked tools in one pull request.
//
// Run locally:  node .github/scripts/review-reminder.mjs [YYYY-MM-DD]
// Writes review-report.md (the issue body) and review-summary.env (DUE, FLAGS, TITLE).

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { lookupsToCheck, ROBOTS_GET_LOGIN } from "./check-lookups.mjs";

export const REVIEW_EVERY_DAYS = 90;
const RATING = { public: "Submissions public", active: "Contacts target", passive: "Passive lookup", reference: "Reference" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Markdown-safe text: tool names and notes come from tools.json, but a stray * or [ shouldn't change the issue.
export function md(s) { return String(s ?? "").replace(/[\\`*_[\]<>|#]/g, c => "\\" + c).replace(/\s+/g, " ").trim(); }
const day = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export function daysBetween(fromIso, toIso) { return Math.round((day(toIso) - day(fromIso)) / 86400000); }
export function prettyDate(iso) { return `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`; }

// Never reviewed first, then the oldest review first.
export function dueTools(data, today, every = REVIEW_EVERY_DAYS) {
  return data.tools
    .map(t => ({ tool: t, age: t.reviewed ? daysBetween(t.reviewed, today) : null }))
    .filter(x => x.age === null || x.age >= every)
    .sort((a, b) => (a.age === null ? -1 : 0) - (b.age === null ? -1 : 0) || (b.age ?? 0) - (a.age ?? 0));
}

// Simple word checks for ratings that may be wrong. Each one is a prompt for a human, never a verdict.
// "scanning"/"scanner" are left out on purpose: Passive tools such as GreyNoise describe other people scanning.
const RISKY_WORDS = /\b(scan|scans|upload|uploads|uploaded|uploading|sandbox|sandboxes|submit|submits|submitted|submitting|submission|submissions|live)\b/i;
const SAYS_PUBLIC = /\b(public|publicly|visible|anyone|others|shared|community|published|everyone|listed|searchable|indexed|sees|see|logs|logged)\b|search engines?/i;
const SAYS_CONTACT = /\b(contact|contacts|connect|connects|visit|visits|fetch|fetches|request|requests|scan|scans|query|queries|target|traffic|send|sends|sent|reach|reaches|lookup|lookups|check|checks|probe|probes|screenshot|screenshots|load|loads|loaded|open|opens)\b/i;
export function flagTools(data) {
  const out = [];
  for (const t of data.tools) {
    const why = [];
    if (t.opsec === "passive" || t.opsec === "reference") {
      const m = RISKY_WORDS.exec(t.desc || "");
      if (m) why.push(`rated ${RATING[t.opsec]} but its description mentions "${m[1].toLowerCase()}"`);
    }
    // CVE and ATT&CK lookups are fine on a Reference tool: those IDs are public and say nothing about the analyst's case.
    const sensitive = Object.keys(t.lookups || {}).filter(k => k !== "cve" && k !== "attack");
    if (t.opsec === "reference" && sensitive.length) why.push(`rated Reference (no indicator entered) but has ${sensitive.join(", ")} lookup buttons`);
    if (t.opsec === "public" && !SAYS_PUBLIC.test(t.opsecNote || "")) why.push("its OPSEC note doesn't clearly say what becomes public");
    if (t.opsec === "active" && !SAYS_CONTACT.test(t.opsecNote || "")) why.push("its OPSEC note doesn't clearly say what gets contacted");
    if (why.length) out.push({ tool: t, why });
  }
  return out;
}

export function reviewIssue(data, today, { repo = "Tatey6/OSINT---Cyber-Tools", runUrl = "" } = {}) {
  const due = dueTools(data, today);
  // Flags are shown only on tools that are due: a tool reviewed in the last 90 days has already been judged by a person.
  const dueIds = new Set(due.map(x => x.tool.id));
  const flags = flagTools(data).filter(f => dueIds.has(f.tool.id));
  const flagById = Object.fromEntries(flags.map(f => [f.tool.id, f.why]));
  const samples = {};
  for (const l of lookupsToCheck(data)) (samples[l.id] ||= []).push(l);
  const quarter = `${MONTHS[+today.slice(5, 7) - 1]} ${today.slice(0, 4)}`;
  const title = `Quarterly review (${quarter}): ${due.length} tool${due.length === 1 ? "" : "s"} due`;

  const L = [];
  L.push(`Every 3 months this robot lists the tools whose OPSEC review is due: never reviewed, or last reviewed ${REVIEW_EVERY_DAYS} or more days ago. Tick each tool once you've checked it.`, "");
  L.push("**For each tool, in a private window, signed out:**");
  L.push("1. Still free without signing up? At least one basic lookup must work signed out.");
  L.push("2. Still does what the description says, and still run by the company or person it names?");
  L.push("3. Is the OPSEC rating right? Public: does the note say exactly what becomes visible to others? Active: what gets contacted?");
  L.push("4. Click each sample lookup. Does the page show results for the sample?", "");
  L.push("When you're done, ask Claude to set the review dates for the ticked tools (one pull request), fix or remove anything that failed, and close this issue.", "");

  L.push(`## Due for review (${due.length})`, "");
  if (!due.length) L.push("Nothing is due this time.", "");
  for (const { tool: t, age } of due) {
    const when = age === null ? "never reviewed" : `last reviewed ${prettyDate(t.reviewed)} (${age} days ago)`;
    L.push(`- [ ] **${md(t.name)}** (\`${t.id}\`) · ${RATING[t.opsec] || md(t.opsec)} · ${when}`);
    const links = [`[Open](<${t.url}>)`, ...(samples[t.id] || []).map(s => `[${s.kind}: ${md(s.sample.length > 20 ? s.sample.slice(0, 12) + "…" : s.sample)}](<${s.url}>)`)];
    L.push(`  ${links.join(" · ")}`);
    if ((t.opsecNote || "").trim()) L.push(`  OPSEC note: ${md(t.opsecNote)}`);
    if (flagById[t.id]) L.push(`  ⚠ **Check the rating:** ${flagById[t.id].join("; ")}`);
  }
  if (due.length) L.push("");
  if (flags.length) L.push(`⚠ marks a possible mislabel found by a simple word check (${flags.length} this time). It may well be fine: decide when you check the tool.`, "");

  L.push("## Also check", "");
  const robots = Object.entries(ROBOTS_GET_LOGIN);
  if (robots.length) {
    L.push("- **Sites the Lookup check can't read** (`ROBOTS_GET_LOGIN` in `check-lookups.mjs`). Open each lookup signed out; if it now needs a login for people too, the lookup comes off:");
    for (const [id, note] of robots) {
      const t = data.tools.find(x => x.id === id);
      L.push(`  - **${md(t ? t.name : id)}**: ${md(note)}`);
    }
  }
  L.push(`- **The latest Lookup check's Worth a look and Couldn't verify lists**: [Lookup check runs](https://github.com/${repo}/actions/workflows/lookup-check.yml) → newest run → Summary. Click those lookups yourself.`);
  L.push("- **A quick \"widely used tools we're missing\" check.** The weekly finder can't see everything.", "");
  L.push("---");
  L.push(`Opened by the **Quarterly review** robot (\`.github/workflows/review-reminder.yml\`) on ${prettyDate(today)}${runUrl ? ` ([run](${runUrl}))` : ""}. Review dates live in \`tools.json\` (\`reviewed\`).`);

  let body = L.join("\n") + "\n";
  if (body.length > 60000) body = body.slice(0, 59000) + "\n\n…the list is too long for one issue. The full list is in the run's Summary.\n";
  return { title, body, due, flags };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const today = process.argv[2] || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) { console.error(`"${today}" isn't a date like 2027-02-01.`); process.exit(1); }
  const data = JSON.parse(readFileSync("tools.json", "utf8"));
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";
  const r = reviewIssue(data, today, { repo: process.env.GITHUB_REPOSITORY || undefined, runUrl });
  writeFileSync("review-report.md", r.body);
  writeFileSync("review-summary.env", `DUE=${r.due.length}\nFLAGS=${r.flags.length}\nTITLE=${JSON.stringify(r.title)}\n`);
  console.log(`${r.title}. ${r.flags.length} possible mislabel${r.flags.length === 1 ? "" : "s"}.`);
}
