// Tests for the monthly "Update domain endings" robot (.github/scripts/update-tlds.mjs).
// Run in the repo folder:   node --test ".github/tests/*.test.mjs"

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseIana, mergeEndings, renderTlds, bumpVersions, nextVersion, VERSIONED_FILES } from "../scripts/update-tlds.mjs";
import { TLDS, TLDS_UPDATED } from "../../tlds.js";

// A stand-in for IANA's file: the current list in capitals, plus a header.
const fakeIana = extra => `# Version 2026120100, Last Updated Tue Dec  1 07:07:01 2026 UTC\n${[...TLDS].filter(t => t !== "onion").concat(extra).map(t => t.toUpperCase()).join("\n")}\n`;

describe("parseIana", () => {
  test("reads the version and the endings, in lower case", () => {
    const r = parseIana(fakeIana(["XN--NEWTLD1A"]));
    assert.equal(r.version, "2026120100");
    assert.ok(r.endings.includes("com"));
    assert.ok(r.endings.includes("xn--newtld1a"));
    assert.ok(!r.endings.some(t => t.startsWith("#")));
  });
  test("refuses a page that isn't the real list (so nothing is changed)", () => {
    assert.throws(() => parseIana("<html><body>Service unavailable</body></html>"), /Unexpected line|looks wrong/);
    assert.throws(() => parseIana("# Version 1\nCOM\nNET\n"), /looks wrong/);
  });
});

describe("mergeEndings", () => {
  test("adds new endings and never removes any", () => {
    const r = mergeEndings(["com", "net", "onion", "oldtld"], ["com", "net", "newtld"]);
    assert.deepEqual(r.added, ["newtld"]);
    assert.deepEqual(r.retired, ["oldtld", "onion"]);
    assert.deepEqual(r.list, ["com", "net", "newtld", "oldtld", "onion"]);
  });
  test("the current list against itself adds nothing", () => {
    const r = mergeEndings([...TLDS], parseIana(fakeIana([])).endings);
    assert.deepEqual(r.added, []);
    assert.equal(r.list.length, TLDS.size);
  });
});

describe("renderTlds", () => {
  test("writes a file that loads back as the same list", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tlds-"));
    try {
      const list = [...TLDS, "newtld"];
      const file = join(dir, "tlds.js");
      writeFileSync(file, renderTlds(list, "2026-12-15", "Last change: test."));
      const m = await import(pathToFileURL(file).href);
      assert.equal(m.TLDS_UPDATED, "2026-12-15");
      assert.equal(m.TLDS.size, TLDS.size + 1);
      assert.ok(m.TLDS.has("newtld") && m.TLDS.has("com") && m.TLDS.has("onion"));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  test("the current tlds.js has a date and a sensible size", () => {
    assert.match(TLDS_UPDATED, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(TLDS.size > 1400, `only ${TLDS.size} endings`);
    for (const t of TLDS) assert.match(t, /^[a-z0-9-]+$/);
  });
});

describe("nextVersion", () => {
  test("today's date when it's newer than the current number", () => assert.equal(nextVersion("20261215", "20261214"), "20261215"));
  test("the next number when today's is already used (Validate needs a new one)", () => {
    assert.equal(nextVersion("20261215", "20261215"), "20261216");
    assert.equal(nextVersion("20261215", "20261220"), "20261221");
  });
  test("today's date when the current number can't be read", () => assert.equal(nextVersion("20261215", undefined), "20261215"));
});

describe("bumpVersions", () => {
  test("sets every ?v=YYYYMMDD and nothing else", () => {
    const html = `<link href="a.css?v=20261130"><script src="b.js?v=20261129"></script><!-- set the same new ?v= on all -->`;
    assert.equal(bumpVersions(html, "20261215"), `<link href="a.css?v=20261215"><script src="b.js?v=20261215"></script><!-- set the same new ?v= on all -->`);
  });
  test("covers every versioned link in the real files (6: 4 in index.html, 1 in app.js, 1 in lookup.js)", () => {
    const counts = Object.fromEntries(VERSIONED_FILES.map(f => [f, (readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").match(/\?v=\d{8}\b/g) || []).length]));
    assert.deepEqual(counts, { "index.html": 4, "app.js": 1, "lookup.js": 1 });
  });
  test("all versioned links share one number today", () => {
    const all = VERSIONED_FILES.flatMap(f => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").match(/\?v=\d{8}\b/g) || []);
    assert.equal(new Set(all).size, 1, `mixed versions: ${[...new Set(all)].join(", ")}`);
  });
});
