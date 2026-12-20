// Tests for review dates and the Quarterly review robot (item 10).
// Run in the repo folder:   node --test ".github/tests/*.test.mjs"

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dueTools, flagTools, reviewIssue, daysBetween, prettyDate, md } from "../scripts/review-reminder.mjs";
import { validate } from "../scripts/validate-tools.mjs";
import { buildEntry, parseIssue } from "../scripts/suggestion.mjs";

const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
const tool = (o = {}) => ({ id: "x", name: "X", url: "https://x.example.com", desc: "Looks things up.", cats: ["intel"], tags: ["intel"], opsec: "passive", opsecNote: "", ...o });

describe("review dates in tools.json", () => {
  test("the original audit is dated 24 Nov; newer tools are unreviewed or reviewed on their add date", () => {
    const cutoff = "2026-11-24";
    const audited = data.tools.filter(t => !t.added || t.added <= cutoff);
    assert.equal(audited.length, 64);
    assert.ok(audited.every(t => t.reviewed === cutoff));
    const withDate = data.tools.filter(t => t.reviewed);
    const without = data.tools.filter(t => !t.reviewed);
    assert.ok(without.every(t => t.added > cutoff));
    assert.ok(data.tools.filter(t => t.added > cutoff).every(t => !t.reviewed || t.reviewed === t.added));
    assert.equal(withDate.length + without.length, data.tools.length);
  });
  test("the validator accepts a review date and refuses a bad or future one", () => {
    const base = JSON.parse(JSON.stringify(data));
    const latest = data.tools.reduce((max, t) => t.reviewed && t.reviewed > max ? t.reviewed : max, "2026-11-24");
    const tomorrow = new Date(Date.parse(latest) + 86400000).toISOString().slice(0, 10);
    const errs = d => validate(d, { today: latest }).errors.join("\n");
    assert.equal(errs(base), "");
    base.tools[0].reviewed = "24 Nov";      assert.match(errs(base), /reviewed must be a date/);
    base.tools[0].reviewed = "2026-13-45";  assert.match(errs(base), /reviewed must be a date/);
    base.tools[0].reviewed = "2027-01-01";  assert.match(errs(base), /in the future/);
    base.tools[0].reviewed = tomorrow;      assert.equal(errs(base), "", "tomorrow is allowed (time zones)");
  });
  test("an approved suggestion counts as reviewed on the day it's added", () => {
    const body = "### Tool name\n\nExample Lookup\n\n### Link\n\nhttps://example.com\n\n### What it does\n\nLooks up domains.\n\n### Categories\n\nThreat intel\n\n### OPSEC rating\n\nPassive: searches existing data only\n";
    const built = buildEntry(parseIssue(body), data, "2026-12-13");
    assert.equal(built.entry.added, "2026-12-13");
    assert.equal(built.entry.reviewed, "2026-12-13");
  });
});

describe("which tools are due", () => {
  test("never reviewed, or 90+ days ago; never-reviewed first, then oldest", () => {
    const d = { tools: [tool({ id: "a", reviewed: "2026-11-24" }), tool({ id: "b" }), tool({ id: "c", reviewed: "2026-08-01" }), tool({ id: "d", reviewed: "2026-09-14" })] };
    assert.deepEqual(dueTools(d, "2026-12-13").map(x => x.tool.id), ["b", "c", "d"]);   // d is exactly 90 days
    assert.deepEqual(dueTools(d, "2026-12-12").map(x => x.tool.id), ["b", "c"]);        // d is 89 days
  });
  test("real list: on 1 Feb 2027 the 26 newer tools are due; on 1 May 2027 all tools are due", () => {
    assert.equal(dueTools(data, "2027-02-01").length, 26);
    assert.equal(dueTools(data, "2027-05-01").length, data.tools.length);
  });
  test("dates", () => {
    assert.equal(daysBetween("2026-11-24", "2027-02-22"), 90);
    assert.equal(prettyDate("2027-02-01"), "1 Feb 2027");
  });
});

describe("possible mislabels", () => {
  test("flags risky words on Passive tools, Reference tools with sensitive lookups, and vague notes", () => {
    const f = flagTools({ tools: [
      tool({ id: "up", desc: "Upload a file to check it." }),
      tool({ id: "ref", opsec: "reference", lookups: { ip: "https://x.example.com/{value}" } }),
      tool({ id: "pub", opsec: "public", opsecNote: "Be careful." }),
      tool({ id: "act", opsec: "active", opsecNote: "Be careful." }),
    ] });
    assert.deepEqual(f.map(x => x.tool.id), ["up", "ref", "pub", "act"]);
  });
  test("doesn't flag ordinary wording", () => {
    const f = flagTools({ tools: [
      tool({ id: "gn", desc: "Identifies IPs scanning the internet; separates benign scanners from threats." }),
      tool({ id: "cve", opsec: "reference", lookups: { cve: "https://x.example.com/{value}" } }),
      tool({ id: "pub", opsec: "public", opsecNote: "The URL and the report are public." }),
      tool({ id: "act", opsec: "active", opsecNote: "The tool connects to the site." }),
    ] });
    assert.deepEqual(f, []);
  });
  test("real list: only a couple of flags, so they don't become noise", () => {
    assert.ok(flagTools(data).length <= 3, flagTools(data).map(x => x.tool.id).join(", "));
  });
});

describe("the issue", () => {
  const r = reviewIssue(data, "2027-02-01", { repo: "Tatey6/OSINT---Cyber-Tools" });
  test("title and one checkbox per due tool", () => {
    assert.equal(r.title, "Quarterly review (Feb 2027): 26 tools due");
    assert.equal((r.body.match(/^- \[ \] /gm) || []).length, 26);
    assert.match(r.body, /\*\*Triage\*\* \(`triage`\) · Submissions public · never reviewed/);
  });
  test("sample lookup links and the robots-only list are included", () => {
    assert.match(r.body, /\[hash: [^\]]+\]\(<https:\/\/tria\.ge\//);
    assert.match(r.body, /LeakIX/);
    assert.match(r.body, /actions\/workflows\/lookup-check\.yml/);
  });
  test("flags only show on tools that are due", () => {
    assert.ok(r.flags.every(f => !f.tool.reviewed));
    const may = reviewIssue(data, "2027-05-01");
    assert.ok(may.flags.length >= r.flags.length);
  });
  test("nothing due gives an empty list, not an error", () => {
    const d = { tools: [tool({ reviewed: "2027-01-20" })] };
    const e = reviewIssue(d, "2027-02-01");
    assert.equal(e.due.length, 0);
    assert.match(e.body, /Nothing is due this time/);
  });
  test("names and notes can't change the issue's markdown", () => {
    assert.equal(md("A*B_[c](d)<e>|#"), "A\\*B\\_\\[c\\](d)\\<e\\>\\|\\#");
    const d = { tools: [tool({ name: "Evil](https://bad) **x**", opsec: "public", opsecNote: "<img src=x> is public" })] };
    const body = reviewIssue(d, "2027-02-01").body;
    assert.ok(body.includes("Evil\\](https://bad) \\*\\*x\\*\\*"), "the name is shown escaped");
    assert.doesNotMatch(body, /[^\\]\]\(https:\/\/bad\)/, "no unescaped link");
    assert.doesNotMatch(body, /[^\\]<img/, "no unescaped HTML");
  });
});
