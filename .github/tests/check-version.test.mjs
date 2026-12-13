// Tests for the file-version check (.github/scripts/check-version.mjs), run by Validate.
// Run in the repo folder:   node --test ".github/tests/*.test.mjs"

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionLinks, checkConsistent, checkBumped, CODE_FILES, EXPECTED_LINKS } from "../scripts/check-version.mjs";
import { VERSIONED_FILES } from "../scripts/update-tlds.mjs";

const read = f => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
const real = () => Object.fromEntries(VERSIONED_FILES.map(f => [f, read(f)]));
const setV = (files, v, only) => Object.fromEntries(Object.entries(files).map(([k, t]) => [k, only && k !== only ? t : t.replace(/\?v=\d{8}\b/g, `?v=${v}`)]));

describe("file versions: all links match", () => {
  test("the repo as it is passes, with all 6 links found", () => {
    const r = checkConsistent(real());
    assert.deepEqual(r.errors, []);
    assert.match(r.version, /^\d{8}$/);
    assert.equal(versionLinks(real()).length, EXPECTED_LINKS.length);
  });
  test("one file with a different number fails", () => {
    const r = checkConsistent(setV(real(), "20991231", "lookup.js"));
    assert.equal(r.version, null);
    assert.match(r.errors.join(" "), /don't match.*lookup\.js → tlds\.js\?v=20991231/);
  });
  test("a link without ?v= fails", () => {
    const files = real();
    files["app.js"] = files["app.js"].replace(/lookup\.js\?v=\d{8}/, "lookup.js");
    assert.match(checkConsistent(files).errors.join(" "), /app\.js has no \?v= on its link to lookup\.js/);
  });
  test("a number that isn't 8 digits fails", () => {
    assert.match(checkConsistent(setV(real(), "2026121")).errors.join(" "), /isn't an 8-digit number/);
  });
  test("the code files are the ones index.html's comment names", () => {
    const comment = read("index.html").match(/<!-- File version:([^>]*)-->/)[1];
    for (const f of CODE_FILES) assert.ok(comment.includes(f.replace("fonts/", "")), `${f} missing from the comment`);
  });
});

describe("file versions: a code change needs a new number", () => {
  test("app.js changed, number unchanged: fails", () => {
    assert.match(checkBumped(["app.js", "README.md"], "20261214", "20261214").join(" "), /app\.js changed but \?v= is still 20261214/);
  });
  test("every code file counts, fonts.css included", () => {
    for (const f of CODE_FILES) assert.equal(checkBumped([f], "20261214", "20261214").length, 1, f);
  });
  test("code changed with a new number: passes", () => {
    assert.deepEqual(checkBumped(["lookup.js", "index.html", "app.js"], "20261214", "20261215"), []);
  });
  test("no code files changed (tools.json, docs, robots): passes without a new number", () => {
    assert.deepEqual(checkBumped(["tools.json", "README.md", ".github/scripts/discover-tools.mjs", ".github/discovery-sources.json"], "20261214", "20261214"), []);
  });
});
