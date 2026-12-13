// Tests for the "Report a problem" link on each card and its issue form (item 11).
// Run in the repo folder:   node --test ".github/tests/*.test.mjs"

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { reportProblemUrl, REPO_URL, REPORT_TEMPLATE } from "../../lookup.js";
import { parseIssue } from "../scripts/suggestion.mjs";

const form = readFileSync(new URL(`../ISSUE_TEMPLATE/${REPORT_TEMPLATE}`, import.meta.url), "utf8");
const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));

describe("report a problem: the card link", () => {
  test("opens the form with the title and the tool filled in", () => {
    const u = new URL(reportProblemUrl({ id: "virustotal", name: "VirusTotal" }));
    assert.equal(u.origin + u.pathname, `${REPO_URL}/issues/new`);
    assert.equal(u.searchParams.get("template"), "report-problem.yml");
    assert.equal(u.searchParams.get("title"), "Problem: VirusTotal");
    assert.equal(u.searchParams.get("tool"), "VirusTotal (virustotal)");
  });
  test("names with spaces, dashes and & are encoded safely", () => {
    const u = new URL(reportProblemUrl({ id: "otx-alienvault", name: "OTX – AlienVault & Co" }));
    assert.equal(u.searchParams.get("tool"), "OTX – AlienVault & Co (otx-alienvault)");
    assert.equal([...u.searchParams.keys()].join(","), "template,title,tool");
  });
  test("every real tool gets a working link", () => {
    for (const t of data.tools) assert.equal(new URL(reportProblemUrl(t)).searchParams.get("tool"), `${t.name} (${t.id})`, t.id);
  });
  test("the repo address matches the site's other links", () => {
    assert.ok(readFileSync(new URL("../../index.html", import.meta.url), "utf8").includes(`${REPO_URL}/issues/new?template=suggest-tool.yml`));
  });
});

describe("report a problem: the form", () => {
  test("the template exists and has the field the link fills in", () => {
    assert.ok(existsSync(new URL(`../ISSUE_TEMPLATE/${REPORT_TEMPLATE}`, import.meta.url)));
    assert.match(form, /^\s+id: tool$/m);
    assert.match(form, /^title: "Problem: "$/m);
  });
  test("it points security problems to private reporting", () => {
    assert.match(form, /security\/advisories\/new/);
  });
  test("the issue chooser has no second security entry (GitHub adds its own)", () => {
    assert.doesNotMatch(readFileSync(new URL("../ISSUE_TEMPLATE/config.yml", import.meta.url), "utf8"), /contact_links/);
  });
  test("the suggestion robot ignores a problem report", () => {
    const body = "### Tool\n\nVirusTotal (virustotal)\n\n### What's wrong?\n\nA lookup button doesn't show results\n\n### Details\n\nThe URL lookup says Something went wrong.\n\n### Checks\n\n- [X] I checked in a private window, signed out";
    assert.equal(parseIssue(body).isSuggestion, false);
  });
});
