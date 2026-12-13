// Tests for view links (…/#cat=malware) and the "By lookup type" filter (item 13).
// Run in the repo folder:   node --test ".github/tests/*.test.mjs"

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { catFromHash, hashForCat, hasLookup } from "../../lookup.js";
import { LOOKUP_TYPES } from "../scripts/validate-tools.mjs";

const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const staticCats = [...html.matchAll(/class="filter-btn[^"]*" data-cat="([^"]+)"/g)].map(m => m[1]);

describe("view links", () => {
  test("reads a view from the address", () => {
    assert.equal(catFromHash("#cat=malware"), "malware");
    assert.equal(catFromHash("#cat=lookup-hash"), "lookup-hash");
    assert.equal(catFromHash("#cat=MALWARE"), "malware");
    assert.equal(catFromHash("#cat=passive"), "passive");
  });
  test("ignores anything else", () => {
    for (const h of ["", "#", "#cat=", "#malware", "#cat=<img src=x>", "#cat=mal ware", "#cat=malware&q=8.8.8.8",
                     "#q=8.8.8.8", "#cat=" + "a".repeat(41), "#cat=../x", null, undefined])
      assert.equal(catFromHash(h), null, String(h));
  });
  test("writes the address for a view; All tools has none", () => {
    assert.equal(hashForCat("malware"), "#cat=malware");
    assert.equal(hashForCat("lookup-ip"), "#cat=lookup-ip");
    assert.equal(hashForCat("all"), "");
    assert.equal(hashForCat(""), "");
  });
  test("every category in tools.json and every view button can be linked", () => {
    const ids = [...data.categories.map(c => c.id), ...staticCats];
    assert.ok(ids.length > 15);
    for (const id of ids) assert.equal(catFromHash(hashForCat(id) || "#cat=all"), id, id);
  });
});

describe("by lookup type", () => {
  const lookupBtns = staticCats.filter(c => c.startsWith("lookup-")).map(c => c.slice(7));
  test("there's one button per lookup type, in the validator's order", () => {
    assert.deepEqual(lookupBtns, LOOKUP_TYPES);
  });
  test("every button finds at least one tool", () => {
    for (const type of lookupBtns) assert.ok(data.tools.some(t => hasLookup(t, type)), type);
  });
  test("counts match the lookups in tools.json", () => {
    const vt = data.tools.find(t => t.id === "virustotal");
    assert.ok(hasLookup(vt, "ip") && hasLookup(vt, "hash"));
    assert.equal(hasLookup({ lookups: {} }, "ip"), false);
    assert.equal(hasLookup({}, "ip"), false);
    assert.equal(hasLookup(null, "ip"), false);
    assert.equal(hasLookup({ lookups: { hash: { url: "https://x/{value}", only: ["sha256"] } } }, "hash"), true);
  });
});
