// Tests for lookup.js: indicator detection, refang/defang, list splitting and
// lookup links. The site (app.js) and the monthly Lookup check both use lookup.js,
// so a mistake there breaks the lookup box for everyone.
//
// Run in the repo folder:   node --test .github/tests/
// Validate runs these on every pull request. No dependencies: Node's own test runner.
//
// "todo" tests describe known gaps that a later change will fix. They still run
// and are reported as TODO, but they never turn the run red. When a fix lands,
// remove the { todo } so the test becomes a normal, blocking one.

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../../lookup.js";
import { detect, refang, defang, privateIPv4, fillTemplate, lookupsFor, splitIndicators, TYPE_LABEL, LOOKUP_KEY, favouritesFirst, markdownTable, hitLabel, hitNote } from "../../lookup.js";

// What the lookup box does with what you paste: re-fang first, then detect.
const read = raw => detect(refang(raw));

const EICAR = {
  md5: "44d88612fea8a8f36de82e1278abb02f",
  sha1: "3395856ce81f2b7382dee72602f798b642f14140",
  sha256: "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f",
};

describe("detect: recognises each indicator type", () => {
  const cases = [
    ["8.8.8.8", "ipv4", "8.8.8.8"],
    ["2001:4860:4860::8888", "ipv6", "2001:4860:4860::8888"],
    ["2001:DB8::1", "ipv6", "2001:db8::1"],
    ["google.com", "domain", "google.com"],
    ["Example.COM", "domain", "example.com"],
    ["sub.example.co.uk", "domain", "sub.example.co.uk"],
    ["https://evil.example.com/login", "url", "https://evil.example.com/login"],
    ["www.evil.example.com/path", "url", "http://www.evil.example.com/path"],
    [EICAR.md5, "md5", EICAR.md5],
    [EICAR.sha1, "sha1", EICAR.sha1],
    [EICAR.sha256, "sha256", EICAR.sha256],
    [EICAR.sha256.toUpperCase(), "sha256", EICAR.sha256],
    ["bob@phish.example.com", "email", "bob@phish.example.com"],
    ["user@sub.example.co.uk", "email", "user@sub.example.co.uk"],
    ["CVE-2021-44228", "cve", "CVE-2021-44228"],
    ["cve-2021-44228", "cve", "CVE-2021-44228"],
    ["CVE-2024-123456", "cve", "CVE-2024-123456"],
  ];
  for (const [input, type, value] of cases) {
    test(`${input} → ${type}`, () => {
      const hit = detect(input);
      assert.ok(hit, `${input} wasn't recognised`);
      assert.equal(hit.type, type);
      assert.equal(hit.value, value);
    });
  }

  test("a URL also gives its host, for the domain or IP lookups", () => {
    assert.equal(detect("https://evil.example.com/login").host, "evil.example.com");
    assert.equal(detect("http://1.2.3.4/x").host, "1.2.3.4");
    assert.equal(detect("http://[2001:db8::1]/x").host, "2001:db8::1");
  });

  test("every type has a label and a lookup group", () => {
    for (const type of ["ipv4", "ipv6", "domain", "url", "md5", "sha1", "sha256", "email", "cve", "asn", "attack"]) {
      assert.ok(TYPE_LABEL[type], `no label for ${type}`);
      assert.ok(LOOKUP_KEY[type], `no lookup group for ${type}`);
    }
  });
});

describe("detect: rejects things that aren't indicators", () => {
  for (const input of ["", "hello", "1234", "a.b", "256.1.1.1", "01.2.3.4", "1.2.3", "CVE-21-1", "not an email@", "abc123"]) {
    test(JSON.stringify(input), () => assert.equal(detect(input), null));
  }
});

describe("refang: defanged input comes back usable", () => {
  const cases = [
    ["hxxps://evil[.]com", "https://evil.com"],
    ["hxxp://evil[.]com/a", "http://evil.com/a"],
    ["evil[.]com", "evil.com"],
    ["evil(.)com", "evil.com"],
    ["evil{.}com", "evil.com"],
    ["evil [.] com", "evil.com"],
    ["evil[dot]com", "evil.com"],
    ["evil(dot)com", "evil.com"],
    ["evil\\.com", "evil.com"],
    ["bob[@]phish[.]co", "bob@phish.co"],
    ["bob[at]phish[.]co", "bob@phish.co"],
    ["fxp://files[.]example", "ftp://files.example"],
    ["<https://evil.com>", "https://evil.com"],
    ["\"8.8.8.8\",", "8.8.8.8"],
    ["  8.8.8.8  ", "8.8.8.8"],
    ["1[.]2[.]3[.]4", "1.2.3.4"],
  ];
  for (const [input, out] of cases) test(`${input} → ${out}`, () => assert.equal(refang(input), out));

  test("refanged input is detected as the right type", () => {
    assert.equal(read("hxxps://evil[.]com/x").type, "url");
    assert.equal(read("evil [.] com").type, "domain");
    assert.equal(read("bob[@]phish[.]co").type, "email");
    assert.equal(read("1[.]2[.]3[.]4").type, "ipv4");
  });
});

describe("defang: safe to paste into a ticket", () => {
  test("URL", () => assert.equal(defang("https://evil.com/a.b", "url"), "hxxps://evil[.]com/a[.]b"));
  test("domain", () => assert.equal(defang("evil.com", "domain"), "evil[.]com"));
  test("IPv4", () => assert.equal(defang("1.2.3.4", "ipv4"), "1[.]2[.]3[.]4"));
  test("email", () => assert.equal(defang("bob@phish.co", "email"), "bob[@]phish[.]co"));
  test("hashes and CVEs are left alone", () => {
    assert.equal(defang(EICAR.sha256, "sha256"), EICAR.sha256);
    assert.equal(defang("CVE-2021-44228", "cve"), "CVE-2021-44228");
  });
  test("defanged values re-fang to the original", () => {
    for (const [v, type] of [["https://evil.com/a.b?x=1", "url"], ["evil.com", "domain"], ["1.2.3.4", "ipv4"], ["bob@phish.co", "email"]]) {
      assert.equal(refang(defang(v, type)), v);
      assert.equal(read(defang(v, type)).type, type);
    }
  });
});

describe("privateIPv4: private and reserved addresses get the 'check your own logs' note", () => {
  for (const ip of ["10.0.0.1", "10.255.255.255", "172.16.0.1", "172.31.255.255", "192.168.1.1", "127.0.0.1", "169.254.1.1", "100.64.0.1", "100.127.255.255", "0.0.0.0", "224.0.0.1", "255.255.255.255"]) {
    test(`${ip} is private`, () => assert.equal(privateIPv4(ip), true));
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.15.255.255", "172.32.0.1", "100.63.255.255", "100.128.0.1", "192.169.0.1", "11.0.0.1"]) {
    test(`${ip} is public`, () => assert.equal(privateIPv4(ip), false));
  }
});

describe("fillTemplate: fills in lookup addresses", () => {
  test("{value} as typed", () => assert.equal(fillTemplate("https://x.test/ip/{value}", "8.8.8.8", "ipv4"), "https://x.test/ip/8.8.8.8"));
  test("{enc} is URL-encoded", () => assert.equal(fillTemplate("https://x.test/?q={enc}", "https://a.b/c?d=1&e=2", "url"), "https://x.test/?q=https%3A%2F%2Fa.b%2Fc%3Fd%3D1%26e%3D2"));
  test("{enc2} is encoded twice", () => assert.equal(fillTemplate("https://x.test/{enc2}", "a/b", "url"), "https://x.test/a%252Fb"));
  test("{hashtype}", () => assert.equal(fillTemplate("https://x.test/{hashtype}/{value}", EICAR.md5, "md5"), `https://x.test/md5/${EICAR.md5}`));
  test("{cveyear} and {cvenum}", () => assert.equal(fillTemplate("https://x.test/{cveyear}/{cvenum}", "CVE-2021-44228", "cve"), "https://x.test/2021/2021-44228"));
  test("every placeholder is replaced each time it appears", () => assert.equal(fillTemplate("https://x.test/{value}#{value}", "a", "domain"), "https://x.test/a#a"));
  test("unknown placeholders are left alone (the validator rejects them)", () => assert.equal(fillTemplate("https://x.test/{foo}", "a", "domain"), "https://x.test/{foo}"));
});

describe("lookupsFor: which buttons appear, and in what order", () => {
  const tools = [
    { id: "alpha", name: "Alpha", lookups: { ip: "https://alpha.test/{value}", hash: { url: "https://alpha.test/h/{value}", only: ["sha256"] } } },
    { id: "bravo", name: "Bravo", lookupLabel: "Bravo search", lookups: { ip: "https://bravo.test/{value}", domain: { url: "https://bravo.test/d/{value}", label: "Bravo DNS" } } },
    { id: "charlie", name: "Charlie", lookups: { ip: "https://charlie.test/{value}", hash: "https://charlie.test/{hashtype}/{value}" } },
    { id: "delta", name: "Delta" },
  ];
  const ids = list => list.map(l => l.id);

  test("only tools with a lookup for that type", () => {
    assert.deepEqual(ids(lookupsFor(tools, {}, "domain", "a.test")), ["bravo"]);
  });
  test("IPv4 and IPv6 both use the ip lookups", () => {
    assert.deepEqual(ids(lookupsFor(tools, {}, "ipv4", "8.8.8.8")), ["alpha", "bravo", "charlie"]);
    assert.deepEqual(ids(lookupsFor(tools, {}, "ipv6", "2001:db8::1")), ["alpha", "bravo", "charlie"]);
  });
  test("'only' limits a hash lookup to some hash types", () => {
    assert.deepEqual(ids(lookupsFor(tools, {}, "sha256", EICAR.sha256)), ["alpha", "charlie"]);
    assert.deepEqual(ids(lookupsFor(tools, {}, "md5", EICAR.md5)), ["charlie"]);
  });
  test("lookupOrder first, then file order", () => {
    assert.deepEqual(ids(lookupsFor(tools, { ip: ["charlie"] }, "ipv4", "8.8.8.8")), ["charlie", "alpha", "bravo"]);
    assert.deepEqual(ids(lookupsFor(tools, { ip: ["bravo", "alpha"] }, "ipv4", "8.8.8.8")), ["bravo", "alpha", "charlie"]);
  });
  test("an id in lookupOrder that isn't a tool is ignored", () => {
    assert.deepEqual(ids(lookupsFor(tools, { ip: ["gone", "charlie"] }, "ipv4", "8.8.8.8")), ["charlie", "alpha", "bravo"]);
  });
  test("button label: the lookup's label, then lookupLabel, then the tool name", () => {
    assert.equal(lookupsFor(tools, {}, "domain", "a.test")[0].label, "Bravo DNS");
    const ip = lookupsFor(tools, {}, "ipv4", "8.8.8.8");
    assert.equal(ip.find(l => l.id === "bravo").label, "Bravo search");
    assert.equal(ip.find(l => l.id === "alpha").label, "Alpha");
  });
  test("addresses are filled in", () => {
    assert.equal(lookupsFor(tools, {}, "md5", EICAR.md5)[0].href, `https://charlie.test/md5/${EICAR.md5}`);
  });
});

describe("splitIndicators: bulk lookup", () => {
  test("one per line, or separated by commas, semicolons or spaces", () => {
    const r = splitIndicators("8.8.8.8\n1.1.1.1, evil.com; bob@phish.co CVE-2021-44228");
    assert.deepEqual(r.hits.map(h => h.type), ["ipv4", "ipv4", "domain", "email", "cve"]);
    assert.equal(r.tokens, 5);
  });
  test("defanged values with spaces stay one indicator", () => {
    const r = splitIndicators("evil [.] com, hxxps://bad[.]example[.]com/x");
    assert.deepEqual(r.hits.map(h => h.value), ["evil.com", "https://bad.example.com/x"]);
  });
  test("duplicates are dropped, even in different case", () => {
    const r = splitIndicators(`8.8.8.8, 8.8.8.8, ${EICAR.md5}, ${EICAR.md5.toUpperCase()}`);
    assert.equal(r.hits.length, 2);
  });
  test("plain words are counted, not listed; a mistyped indicator is listed as skipped", () => {
    const r = splitIndicators("8.8.8.8, banana, 8.8.8.8, banana, 1.2.3");
    assert.deepEqual(r.unknown, ["1.2.3"]);
    assert.equal(r.words, 2);
    assert.equal(r.hits.length, 1);
  });
  test("stops at 50 and says how many were left out", () => {
    const list = Array.from({ length: 60 }, (_, i) => `8.8.${Math.floor(i / 250)}.${i % 250}`).join("\n");
    const r = splitIndicators(list);
    assert.equal(r.hits.length, 50);
    assert.equal(r.more, 10);
  });
  test("a single indicator is one token", () => {
    assert.equal(splitIndicators("8.8.8.8").tokens, 1);
    assert.equal(splitIndicators("").hits.length, 0);
  });
});

// The real tool list, with the same harmless samples the monthly Lookup check uses.
describe("tools.json: every lookup button builds a working address", () => {
  const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
  const samples = [
    ["ipv4", "8.8.8.8"], ["ipv6", "2001:4860:4860::8888"], ["domain", "google.com"],
    ["url", "https://www.google.com/"], ["md5", EICAR.md5], ["sha1", EICAR.sha1],
    ["sha256", EICAR.sha256], ["email", "test@example.com"], ["cve", "CVE-2021-44228"],
    ["asn", "AS15169"], ["attack", "T1059.001"], ["attack", "G0007"], ["attack", "S0002"],
  ];
  for (const [type, value] of samples) {
    test(`${type} ${value}`, () => {
      assert.equal(detect(value).type, type, "sample isn't detected as its own type");
      const links = lookupsFor(data.tools, data.lookupOrder, type, value);
      // One button per tool with a lookup for this type (respecting "only" on hash lookups).
      const expected = data.tools.filter(t => {
        const raw = t.lookups && t.lookups[LOOKUP_KEY[type]];
        if (!raw) return false;
        const only = typeof raw === "object" ? raw.only : undefined;
        return !Array.isArray(only) || only.includes(type);
      }).map(t => t.id);
      assert.deepEqual([...links.map(l => l.id)].sort(), [...expected].sort(), `${type} buttons don't match the tools with a ${type} lookup`);
      for (const l of links) {
        const where = `${l.id}: ${l.href}`;
        assert.ok(l.label && l.label.trim(), `${l.id} has no button label`);
        assert.equal(new URL(l.href).protocol, "https:", where);
        assert.doesNotMatch(l.href, /\{(value|enc2|enc|hashtype|cveyear|cvenum|asnum|attackpath)\}/, `placeholder left in ${where}`);
      }
    });
  }

  test("buttons follow lookupOrder", () => {
    for (const [type, value] of samples) {
      const links = lookupsFor(data.tools, data.lookupOrder, type, value).map(l => l.id);
      const wanted = (data.lookupOrder[LOOKUP_KEY[type]] || []).filter(id => links.includes(id));
      assert.deepEqual(links.slice(0, wanted.length), wanted, `${type} buttons are out of order`);
    }
  });
});

// ── Internal names, file names and private addresses never get lookup buttons ──
describe("not public: a warning instead of lookups", () => {
  const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
  const noButtons = hit => assert.equal(lookupsFor(data.tools, data.lookupOrder, hit.type, hit.value).length, 0, `${hit.value} got lookup buttons`);

  test("internal hostnames", () => {
    for (const h of ["dc01.corp.local", "printer.lan", "fileserver.internal", "nas.home.arpa", "mail.corp", "router.home", "app.localdomain", "web.test", "evil.example", "x.invalid", "db.localhost"]) {
      const hit = read(h);
      assert.equal(hit?.type, "internal", h);
      assert.equal(hit.kind, "domain", h);
      assert.equal(hit.why, "name", h);
      noButtons(hit);
    }
    assert.equal(read("nas.home.arpa").ending, "home.arpa");
    assert.equal(read("dc01.corp.local").ending, "local");
  });
  test("internal names are lowercased like domains", () => {
    assert.equal(read("DC01.CORP.LOCAL").value, "dc01.corp.local");
  });
  test("file names", () => {
    for (const f of ["invoice.pdf", "setup.exe", "payload.ps1", "report.docx", "dump.evtx", "capture.pcap"]) {
      const hit = read(f);
      assert.equal(hit?.type, "internal", f);
      noButtons(hit);
    }
  });
  test("links to internal names, private addresses and local files", () => {
    const cases = [
      ["https://intranet.corp.local/x", "name"], ["http://localhost:8080/", "name"], ["corp.local/share", "name"],
      ["http://10.0.0.5/admin", "ip"], ["http://192.168.1.1/", "ip"], ["http://[fe80::1]/", "ip"], ["http://[::ffff:10.0.0.1]/", "ip"],
      ["file:///C:/Users/bob/payroll.xlsx", "local"],
    ];
    for (const [u, why] of cases) {
      const hit = read(u);
      assert.equal(hit?.type, "internal", u);
      assert.equal(hit.kind, "url", u);
      assert.equal(hit.why, why, u);
      noButtons(hit);
    }
  });
  test("emails at internal names", () => {
    const hit = read("bob@corp.local");
    assert.equal(hit?.type, "internal");
    assert.equal(hit.kind, "email");
    noButtons(hit);
  });
  test("real public names still get lookups, including newer and unusual endings", () => {
    for (const [v, type] of [["google.com", "domain"], ["update.zip", "domain"], ["film.mov", "domain"], ["site.app", "domain"], ["xn--80ak6aa92e.com", "domain"],
      ["xn--e1afmkfd.xn--p1ai", "domain"], ["abc.com.au", "domain"], ["xyz.onion", "domain"], ["test@example.com", "email"],
      ["https://www.google.com/", "url"], ["http://8.8.8.8/x", "url"], ["http://[2001:db8::1]/x", "url"], ["http://[2001:4860:4860::8888]/", "url"]]) {
      const hit = read(v);
      assert.equal(hit?.type, type, v);
      assert.ok(lookupsFor(data.tools, data.lookupOrder, hit.type, hit.value).length > 0, `${v} lost its lookups`);
    }
  });
  test("internal ones defang as what they look like", () => {
    assert.equal(L.defangHit(read("dc01.corp.local")), "dc01[.]corp[.]local");
    assert.equal(L.defangHit(read("https://intranet.corp.local/x")), "hxxps://intranet[.]corp[.]local/x");
    assert.equal(L.defangHit(read("bob@corp.local")), "bob[@]corp[.]local");
    assert.equal(L.defangHit(read("8.8.8.8")), "8[.]8[.]8[.]8");
  });
  test("bulk lookup lists them as rows (not skipped)", () => {
    const r = splitIndicators("dc01.corp.local, 8.8.8.8, invoice.pdf, google.com");
    assert.deepEqual(r.hits.map(h => h.type), ["internal", "ipv4", "internal", "domain"]);
    assert.deepEqual(r.unknown, []);
  });
  test("private IPv6 addresses get the 'check your own logs' note", () => {
    for (const ip of ["::", "::1", "fc00::5", "fd12:3456::1", "fe80::1", "febf::1", "fec0::1", "ff02::1", "::ffff:10.0.0.1", "::ffff:192.168.1.1"]) assert.equal(L.privateIPv6(ip), true, ip);
    for (const ip of ["2001:4860:4860::8888", "2606:4700:4700::1111", "2001:db8::1", "::ffff:8.8.8.8"]) assert.equal(L.privateIPv6(ip), false, ip);
  });
  test("the list of public domain endings looks right", () => {
    assert.match(L.TLDS_UPDATED, /^\d{4}-\d{2}-\d{2}$/);
    for (const t of ["com", "net", "org", "au", "uk", "io", "zip", "app", "xn--p1ai", "arpa", "onion"]) assert.ok(L.isPublicName(`a.${t}`), t);
    for (const t of ["local", "lan", "internal", "corp", "home", "localdomain", "example", "test", "invalid", "localhost", "pdf", "exe"]) assert.ok(!L.isPublicName(`a.${t}`), t);
    assert.ok(!L.isPublicName("localhost"), "a single label is never public");
  });
});

// ── Link-protection wrappers: lookups go to the real link inside, never the wrapper ──
describe("unwrapping Safe Links, Google redirects and Proofpoint", () => {
  const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
  const buttons = hit => lookupsFor(data.tools, data.lookupOrder, hit.type, hit.value);
  const SL = "https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Fevil.example.com%2Flogin%3Fa%3D1%26b%3D2&data=05%7C02%7Cbob%40contoso.com%7Cabc&sdata=xyz&reserved=0";
  const cases = [
    // [wrapped link, real link, wrapper]
    [SL, "https://evil.example.com/login?a=1&b=2", "Microsoft Safe Links"],
    ["hxxps://nam12[.]safelinks[.]protection[.]outlook[.]com/?url=https%3A%2F%2Fevil.example.com%2F&data=05", "https://evil.example.com/", "Microsoft Safe Links"],
    ["https://statics.teams.cdn.office.net/evergreen-assets/safelinks/1/atp-safelinks.html?url=https%3A%2F%2Fevil.example.com%2Fx&locale=en-us", "https://evil.example.com/x", "Microsoft Safe Links"],
    ["https://www.google.com/url?q=https://evil.example.com/page&sa=D&source=editors", "https://evil.example.com/page", "Google redirect"],
    ["https://www.google.com.au/url?sa=t&url=https%3A%2F%2Fevil.example.com%2F&usg=AOv", "https://evil.example.com/", "Google redirect"],
    // Proofpoint's own published examples (v2, v3, v3 with a "*" token)
    ["https://urldefense.proofpoint.com/v2/url?u=http-3A__www.example.org_url&d=BwdwBAg&c=TIwfCwdwWnrHy3gMA_uzZorHPsT2wfwvKrwfU", "http://www.example.org/url", "Proofpoint URL Defense"],
    ["https://urldefense.com/v3/__http://www.example.com__;!!foo!bar$", "http://www.example.com", "Proofpoint URL Defense"],
    ["https://urldefense.com/v3/__https://google.com:443/search?q=a*test&gs=ps__;Kw!-612Flbf0JvQ3kNJkRi5Jg!Ue6tQ$", "https://google.com:443/search?q=a+test&gs=ps", "Proofpoint URL Defense"],
    ["https://urldefense.com/v3/__https://evil.example.com/login__;!!abc123$", "https://evil.example.com/login", "Proofpoint URL Defense"],
    ["https://urldefense.com/v3/__https://evil.example.com/login**Aid=1__;P3E!!x$", "https://evil.example.com/login?qid=1", "Proofpoint URL Defense"],
    ["https://urldefense.com/v3/__https:/evil.example.com/login__;!!abc!def$", "https://evil.example.com/login", "Proofpoint URL Defense"],
    ["https://urldefense.proofpoint.com/v1/url?u=http%3A%2F%2Fevil.example.com%2Fa&k=abc", "http://evil.example.com/a", "Proofpoint URL Defense"],
    // HTML entities in the wrapped link: "&amp;" becomes "&", and "&amp;lt;" stays "&lt;" (CodeQL alert #1)
    ["https://urldefense.proofpoint.com/v1/url?u=http%3A%2F%2Fevil.example.com%2Fa%3Fx%3D1%26amp%3By%3D2&k=abc", "http://evil.example.com/a?x=1&y=2", "Proofpoint URL Defense"],
    ["https://urldefense.proofpoint.com/v1/url?u=http%3A%2F%2Fevil.example.com%2Fa%3Fq%3D%26amp%3Blt%3B&k=abc", "http://evil.example.com/a?q=&lt;", "Proofpoint URL Defense"],
  ];
  for (const [wrapped, real, by] of cases) {
    test(`${by}: ${real}`, () => {
      const hit = read(wrapped);
      assert.equal(hit?.type, "url", wrapped);
      assert.equal(hit.value, real);
      assert.deepEqual(hit.via, [by]);
      const links = buttons(hit);
      assert.ok(links.length > 0, "the real link gets lookups");
      for (const l of links) assert.doesNotMatch(l.href, /safelinks|urldefense|google\.com(\.au)?%2Furl|google\.com(\.au)?\/url/i, `the wrapper leaked into ${l.href}`);
    });
  }
  test("a wrapper inside a wrapper (Safe Links around Proofpoint)", () => {
    const hit = read("https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Furldefense.proofpoint.com%2Fv2%2Furl%3Fu%3Dhttps-3A__evil.example.com_x%26d%3DDw%26c%3Dabc&data=05");
    assert.equal(hit.value, "https://evil.example.com/x");
    assert.deepEqual(hit.via, ["Microsoft Safe Links", "Proofpoint URL Defense"]);
  });
  test("a wrapped internal link still gets the 'not public' guard", () => {
    const hit = read("https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Fintranet.corp.local%2Fx&data=05");
    assert.equal(hit.type, "internal");
    assert.deepEqual(hit.via, ["Microsoft Safe Links"]);
    assert.equal(buttons(hit).length, 0);
  });
  test("a wrapper whose real link can't be read gets no lookups at all", () => {
    for (const [u, by, domain] of [
      ["https://nam12.safelinks.protection.outlook.com/?data=05%7C02", "Microsoft Safe Links", null],
      ["https://protect-au.mimecast.com/s/AbCdEfGhIj?domain=evil.example.com", "Mimecast", "evil.example.com"],
      ["https://url.au.m.mimecastprotect.com/s/F6rYCAW0hl6wn3CQg3QZ", "Mimecast", null],
      ["https://urldefense.com/v9/__nonsense", "Proofpoint URL Defense", null],
    ]) {
      const hit = read(u);
      assert.equal(hit?.type, "wrapped", u);
      assert.equal(hit.by, by);
      assert.equal(hit.domain, domain);
      assert.equal(buttons(hit).length, 0, `${u} got lookup buttons`);
      assert.match(L.defangHit(hit), /^hxxps:\/\//);
    }
  });
  test("ordinary links on the same sites aren't touched", () => {
    for (const u of ["https://www.google.com/search?q=evil", "https://outlook.com/", "https://www.mimecast.com/products/"]) {
      const hit = read(u);
      assert.equal(hit.type, "url", u);
      assert.equal(hit.via, undefined);
    }
  });
  test("bulk lookup: a Proofpoint link stays one indicator (its ';' isn't a separator)", () => {
    const r = splitIndicators("https://urldefense.com/v3/__http://www.example.com__;!!foo!bar$");
    assert.equal(r.tokens, 1);
    assert.deepEqual(r.hits.map(h => h.value), ["http://www.example.com"]);
    const list = splitIndicators(`${SL}\n8.8.8.8; evil.com`);
    assert.deepEqual(list.hits.map(h => h.type), ["url", "ipv4", "domain"]);
  });
});

// ── "Passive only" also filters the lookup buttons ──
describe("passiveOnly: the lookup buttons Passive only keeps", () => {
  const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
  const rating = Object.fromEntries(data.tools.map(t => [t.id, t.opsec]));
  const samples = [["ipv4", "8.8.8.8"], ["domain", "google.com"], ["url", "https://www.google.com/"], ["sha256", EICAR.sha256], ["md5", EICAR.md5], ["email", "test@example.com"], ["cve", "CVE-2021-44228"], ["asn", "AS15169"], ["attack", "T1059.001"]];
  test("keeps only tools rated passive or reference, in the same order", () => {
    for (const [type, value] of samples) {
      const all = lookupsFor(data.tools, data.lookupOrder, type, value);
      const kept = L.passiveOnly(all, data.tools);
      for (const l of kept) assert.ok(["passive", "reference"].includes(rating[l.id]), `${type}: ${l.id} is ${rating[l.id]}`);
      assert.deepEqual(kept.map(l => l.id), all.map(l => l.id).filter(id => ["passive", "reference"].includes(rating[id])), `${type}: order changed`);
    }
  });
  test("drops the public and active ones (VirusTotal, URLScan, MXToolbox…)", () => {
    const ids = (type, value) => L.passiveOnly(lookupsFor(data.tools, data.lookupOrder, type, value), data.tools).map(l => l.id);
    for (const id of ids("domain", "google.com")) assert.ok(!["virustotal", "urlscan", "mxtoolbox"].includes(id), id);
    const all = lookupsFor(data.tools, data.lookupOrder, "sha256", EICAR.sha256).map(l => l.id);
    const kept = ids("sha256", EICAR.sha256);
    assert.ok(all.length > kept.length, "nothing was dropped for a hash");
    assert.ok(kept.length > 0, "no passive hash lookups left");
  });
  test("a tool missing from the list is dropped (cautious)", () => {
    assert.deepEqual(L.passiveOnly([{ id: "gone", label: "Gone", href: "https://x.test/" }], data.tools), []);
  });
});

// ── Paste anything (item 4, 13 Dec): these were TODO "known gaps" until PR #109. ──
describe("paste anything", () => {
  const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
  test("hxxps[:]// and hxxps[://] are re-fanged", () => {
    assert.equal(refang("hxxps[:]//evil[.]com"), "https://evil.com");
    assert.equal(refang("hxxps[://]evil[.]com"), "https://evil.com");
    assert.equal(refang("hxxp[:]//evil[.]com/a[/]b"), "http://evil.com/a/b");
  });
  test("HXXPS:// becomes https:// (not httpS://)", () => {
    assert.equal(refang("HXXPS://evil[.]com"), "https://evil.com");
    assert.equal(refang("hXXp://evil[.]com"), "http://evil.com");
  });
  test("a trailing full stop doesn't hide an indicator", () => {
    assert.equal(read("evil.example.com.")?.type, "domain");
    assert.equal(read("10.1.2.3.")?.type, "ipv4");
    assert.equal(read("bob@evil.com.")?.value, "bob@evil.com");
    assert.equal(read("<https://evil.com/x>.")?.value, "https://evil.com/x");
    assert.equal(read("(evil.com).")?.value, "evil.com");
  });
  test("a trailing colon is kept, so IPv6 like fe80:: still works", () => {
    assert.equal(read("fe80::")?.type, "ipv6");
    assert.equal(read("2001:db8::8080")?.value, "2001:db8::8080");   // not mistaken for host:port
  });
  test("IP:port and domain:port are recognised", () => {
    assert.equal(read("1.2.3.4:8080")?.type, "ipv4");
    assert.equal(read("evil.com:443")?.type, "domain");
    assert.deepEqual([read("1.2.3.4:8080").value, read("1.2.3.4:8080").port], ["1.2.3.4", "8080"]);
    assert.equal(read("evil.com:99999"), null);                       // not a port
  });
  test("the port never reaches a lookup link", () => {
    const hit = read("8.8.8.8:53");
    for (const l of lookupsFor(data.tools, data.lookupOrder, LOOKUP_KEY[hit.type], hit.value)) assert.doesNotMatch(l.href, /8\.8\.8\.8(:|%3A)53/i, l.href);
  });
  test("indicators are pulled out of a sentence", () => {
    const text = `The user clicked hxxps://login-micros0ft[.]com/auth, then evil.example.com. was contacted from 10.1.2.3. The attachment invoice.pdf had SHA256 ${EICAR.sha256}.`;
    const r = splitIndicators(text);
    const found = r.hits.map(h => `${h.type} ${h.value}`);
    assert.deepEqual(found, ["url https://login-micros0ft.com/auth", "domain evil.example.com", "ipv4 10.1.2.3", "internal invoice.pdf", `sha256 ${EICAR.sha256}`]);
    assert.deepEqual(r.unknown, []);
    assert.equal(r.words, 11);
  });
  test("labels, log fields and abbreviations are words, not skipped indicators", () => {
    const r = splitIndicators(`IP: 8.8.8.8, e.g. evil.com, src=10.0.0.5:51234 dst=203.0.113.7:443 proto=tcp url=https://evil.example.com/x?a=1&b=2 hash="${EICAR.md5}"`);
    assert.deepEqual(r.hits.map(h => `${h.type} ${h.value}${h.port ? ":" + h.port : ""}`),
      ["ipv4 8.8.8.8", "domain evil.com", "ipv4 10.0.0.5:51234", "ipv4 203.0.113.7:443", "url https://evil.example.com/x?a=1&b=2", `md5 ${EICAR.md5}`]);
    assert.deepEqual(r.unknown, []);
    assert.equal(r.words, 3);                                         // IP:, e.g., tcp
  });
  test("a link's own = and ; are left alone", () => {
    assert.equal(splitIndicators("evil.com/login?a=1").hits[0]?.value, "http://evil.com/login?a=1");
    assert.equal(splitIndicators("https://evil.com/?q=a;b").hits[0]?.value, "https://evil.com/?q=a;b");
  });
});

// ── Item 6 (13 Dec): favourites first in the lookup box, and "Copy as table" ──
describe("favourites first", () => {
  const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
  const links = lookupsFor(data.tools, data.lookupOrder, "ipv4", "8.8.8.8");
  test("the sample has buttons to sort", () => assert.ok(links.length > 6));
  test("starred tools come first, the rest keep lookupOrder", () => {
    const ids = links.map(l => l.id), favs = new Set([ids[5], ids[2]]);
    const out = favouritesFirst(links, favs).map(l => l.id);
    assert.deepEqual(out.slice(0, 2), [ids[2], ids[5]]);                 // favourites, in their usual order
    assert.deepEqual(out.slice(2), ids.filter(id => !favs.has(id)));
    assert.equal(out.length, ids.length);
  });
  test("no favourites, or favourites that have no lookup here: order unchanged", () => {
    assert.deepEqual(favouritesFirst(links, new Set()), links);
    assert.deepEqual(favouritesFirst(links, new Set(["not-a-tool"])), links);
  });
});

describe("copy as table", () => {
  const hits = splitIndicators(`hxxps://evil[.]com/x, 10.1.2.3, dc01.corp.local, 1.2.3.4:8080, ${EICAR.sha256}, https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Fevil.example.com%2Fa%7Cb&data=05`).hits;
  const lines = markdownTable(hits).split("\n");
  test("a Markdown table: header, one row per indicator", () => {
    assert.equal(lines[0], "| Type | Indicator (defanged) | Note |");
    assert.equal(lines[1], "|---|---|---|");
    assert.equal(lines.length, 2 + hits.length);
  });
  test("values are defanged and never shortened", () => {
    assert.equal(lines[2], "| URL | hxxps://evil[.]com/x |  |");
    assert.ok(lines.some(l => l.includes(`| SHA-256 hash | ${EICAR.sha256} |`)));
  });
  test("notes: private address, not public, port, unwrapped", () => {
    assert.equal(lines[3], "| IPv4 address | 10[.]1[.]2[.]3 | private address |");
    assert.equal(lines[4], "| Domain (not public) | dc01[.]corp[.]local | not public, no lookups |");
    assert.equal(lines[5], "| IPv4 address | 1[.]2[.]3[.]4 | port 8080 left out |");
    assert.match(lines[7], /unwrapped from Microsoft Safe Links \|$/);
  });
  test("a | in a value can't break the table", () => {
    assert.match(lines[7], /hxxps:\/\/evil\[\.\]example\[\.\]com\/a\\\|b/);
    assert.equal(lines[7].replace(/\\\|/g, "").split("|").length, 5);   // 4 real column separators
  });
  test("labels and notes match the site's", () => {
    assert.equal(hitLabel({ type: "internal", kind: "email" }), "Email address (not public)");
    assert.equal(hitNote({ type: "domain", value: "evil.com" }), "");
  });
});

// ── ASNs and ATT&CK IDs (item 7) ──
describe("ASNs and ATT&CK IDs", () => {
  const data = JSON.parse(readFileSync(new URL("../../tools.json", import.meta.url), "utf8"));
  test("ASNs are recognised and written one way", () => {
    for (const [input, value] of [["AS15169", "AS15169"], ["as15169", "AS15169"], ["ASN15169", "AS15169"], ["AS015169", "AS15169"], ["AS1", "AS1"], ["AS4294967294", "AS4294967294"]])
      assert.deepEqual(detect(input), { type: "asn", value }, input);
  });
  test("reserved or impossible ASNs, and look-alikes, aren't", () => {
    for (const input of ["AS0", "AS4294967295", "AS99999999999", "AS", "AS-15169", "AS 15169", "BAS15169", "AS15169x"])
      assert.ok(!detect(input) || detect(input).type !== "asn", input);
  });
  test("ATT&CK techniques, sub-techniques, groups and software are recognised", () => {
    for (const [input, value] of [["T1059", "T1059"], ["T1059.001", "T1059.001"], ["t1059.001", "T1059.001"], ["G0007", "G0007"], ["s0002", "S0002"]])
      assert.deepEqual(detect(input), { type: "attack", value }, input);
  });
  test("other ATT&CK-like codes aren't (tactics, mitigations, wrong lengths)", () => {
    for (const input of ["TA0001", "M1036", "C0010", "DS0009", "T105", "T10590", "T1059.01", "T1059.0001", "G007", "S00002", "X1059"])
      assert.ok(!detect(input) || detect(input).type !== "attack", input);
  });
  test("where each ID lives on attack.mitre.org", () => {
    assert.equal(L.attackPath("T1059"), "techniques/T1059");
    assert.equal(L.attackPath("T1059.001"), "techniques/T1059/001");
    assert.equal(L.attackPath("G0007"), "groups/G0007");
    assert.equal(L.attackPath("S0002"), "software/S0002");
  });
  test("{asnum} and {attackpath}", () => {
    assert.equal(fillTemplate("https://x.example.com/as{asnum}", "AS15169", "asn"), "https://x.example.com/as15169");
    assert.equal(fillTemplate("https://attack.mitre.org/{attackpath}/", "T1059.001", "attack"), "https://attack.mitre.org/techniques/T1059/001/");
  });
  test("the real buttons: 3 ASN tools and MITRE ATT&CK, at the addresses checked on 13 Dec", () => {
    assert.deepEqual(lookupsFor(data.tools, data.lookupOrder, "asn", "AS15169").map(l => l.href), [
      "https://bgp.he.net/AS15169", "https://ipinfo.io/AS15169", "https://radar.cloudflare.com/as15169"]);
    assert.deepEqual(["T1059.001", "G0007", "S0002"].map(v => lookupsFor(data.tools, data.lookupOrder, "attack", v)[0].href), [
      "https://attack.mitre.org/techniques/T1059/001/", "https://attack.mitre.org/groups/G0007/", "https://attack.mitre.org/software/S0002/"]);
  });
  test("found in ticket text and alerts", () => {
    const r = splitIndicators("Beacon to 8.8.8.8 (AS15169). Technique: T1059.001, actor G0007 using Mimikatz (S0002).");
    assert.deepEqual(r.hits.map(h => `${h.type}:${h.value}`), ["ipv4:8.8.8.8", "asn:AS15169", "attack:T1059.001", "attack:G0007", "attack:S0002"]);
  });
  test("existing indicators are read exactly as before", () => {
    for (const [v, type] of [["8.8.8.8", "ipv4"], ["google.com", "domain"], ["CVE-2021-44228", "cve"], ["AS400.example.com", "domain"], ["invoice.pdf", "internal"], [EICAR.md5, "md5"]])
      assert.equal(detect(v).type, type, v);
  });
});
