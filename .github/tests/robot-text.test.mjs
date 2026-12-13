// Tests for how the finder and the suggestion robot clean text before putting it
// in an issue or comment. Both read text written by strangers (other people's lists,
// the public Suggest a tool form), so it must not break their tables or leave HTML
// tags behind. The Lookup check's tables are tested in check-lookups.test.mjs.
// Run in the repo folder:   node --test ".github/tests/*.test.mjs"

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseLinks, renderIssue } from "../scripts/discover-tools.mjs";
import { reviewComment } from "../scripts/suggestion.mjs";

const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
// A table cell made from "a\|b" must keep the backslash and escape the | : a\\\|b
const ESCAPED = /a\\\\\\\|b/;

describe("finder: list text", () => {
  test("HTML tags are removed until none are left (CodeQL alert #6)", () => {
    const [l] = parseLinks("- [Tool<b>X</b>](https://tool.example.com) - finds <scr<i>ipt>things</scr</i>ipt> fast\n");
    assert.equal(l.name, "ToolX");
    assert.doesNotMatch(l.desc, /<|script>/);
    assert.match(l.desc, /finds .*things.* fast/);
  });
  test("ordinary tags and links still read the same", () => {
    const [l] = parseLinks("- [Tool](https://tool.example.com) - checks <code>DNS</code> and [MX](https://x.example.com) records\n");
    assert.equal(l.desc, "checks DNS and MX records");
  });
  test("a backslash before a | can't break the issue's table (CodeQL alert #3)", () => {
    const l = { name: "a\\|b", url: "https://tool.example.com", host: "tool.example.com", desc: "a\\|b", source: "x/y", section: "", score: 5 };
    const md = renderIssue({ repo: "Tatey6/OSINT---Cyber-Tools", days: 7, items: [l], others: [], sources: [], stats: [], failures: [] });
    assert.match(md, ESCAPED);
    assert.doesNotMatch(md, /a\\\\\|b/);   // the old "a\\|b": backslash kept, | left bare
  });
});

describe("suggestion robot: review comment", () => {
  test("a backslash before a | in the form can't break the table (CodeQL alert #4)", () => {
    const entry = { name: "a\\|b", url: "https://tool.example.com", cats: [], opsec: "passive", opsecNote: "a\\|b" };
    const md = reviewComment({ entry, newCategory: null, errors: [], warnings: [], link: null, data, mode: "preview" });
    assert.match(md, /\| \*\*Name\*\* \| a\\\\\\\|b \|/);
    assert.match(md, ESCAPED);
  });
});
