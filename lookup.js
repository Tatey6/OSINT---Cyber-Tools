// SpotLight lookup logic, shared by the site (app.js) and the monthly
// lookup check (.github/scripts/check-lookups.mjs), so the two can't drift apart.
// Pure functions only: no page, no network.
//
// Lookup links come from each tool's "lookups" in tools.json.
// They're passive only: every link searches the tool's existing data, and
// nothing here makes a tool scan or visit the indicator.
//
// Internal names (dc01.corp.local, printer.lan), file names (invoice.pdf) and links
// to private addresses are detected as type "internal": they get a warning and no
// lookup buttons, so they never end up in a public tool's logs.

import { TLDS, TLDS_UPDATED } from "./tlds.js?v=20261219";
export { TLDS_UPDATED };

export const LOOKUP_KEY = { ipv4:"ip", ipv6:"ip", domain:"domain", url:"url", md5:"hash", sha1:"hash", sha256:"hash", email:"email", cve:"cve", asn:"asn", attack:"attack" };
export const TYPE_LABEL = { ipv4:"IPv4 address", ipv6:"IPv6 address", domain:"Domain", url:"URL", md5:"MD5 hash", sha1:"SHA-1 hash", sha256:"SHA-256 hash", email:"Email address", cve:"CVE", asn:"ASN", attack:"ATT&CK ID", internal:"Not public", wrapped:"Protected link" };

export function fillTemplate(tpl, value, type) {
  const E = encodeURIComponent;
  const parts = { value, enc: E(value), enc2: E(E(value)), hashtype: type, cveyear: "", cvenum: "", asnum: "", attackpath: "" };
  if (type === "cve") { parts.cveyear = value.split("-")[1]; parts.cvenum = value.replace(/^CVE-/, ""); }
  if (type === "asn") parts.asnum = value.replace(/^AS/i, "");
  if (type === "attack") parts.attackpath = attackPath(value);
  return tpl.replace(/\{(value|enc2|enc|hashtype|cveyear|cvenum|asnum|attackpath)\}/g, (m, k) => parts[k]);
}
// Where an ATT&CK ID lives on attack.mitre.org: T1059 → techniques/T1059, T1059.001 → techniques/T1059/001,
// G0007 → groups/G0007, S0002 → software/S0002.
export function attackPath(id) {
  const v = String(id).toUpperCase();
  if (v[0] === "G") return `groups/${v}`;
  if (v[0] === "S") return `software/${v}`;
  return `techniques/${v.replace(".", "/")}`;
}
// One lookup entry in tools.json can be a plain address or { url, only, label }.
export function lookupSpec(raw) {
  return typeof raw === "string" ? { url: raw } : raw;
}
// The lookup buttons for one indicator, in the order set by lookupOrder in tools.json.
export function lookupsFor(tools, lookupOrder, type, value) {
  const key = LOOKUP_KEY[type];
  const out = [];
  if (!key) return out;   // "internal" and anything unknown: no buttons
  for (const t of tools) {
    const raw = t.lookups && t.lookups[key];
    if (!raw) continue;
    const spec = lookupSpec(raw);
    if (Array.isArray(spec.only) && !spec.only.includes(type)) continue;
    out.push({ id: t.id, label: spec.label || t.lookupLabel || t.name, href: fillTemplate(spec.url, value, type) });
  }
  // Hand-picked order from tools.json first; tools not listed keep file order after them.
  const order = (lookupOrder && lookupOrder[key]) || [];
  const rank = id => { const i = order.indexOf(id); return i === -1 ? order.length : i; };
  return out.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l.id) - rank(b.l.id) || a.i - b.i).map(x => x.l);
}

// "Passive only" in the sidebar also applies to the lookup box: keep the buttons of
// tools rated passive or reference, drop the ones rated public or active.
export function passiveOnly(links, tools) {
  const ok = new Set(tools.filter(t => t.opsec === "passive" || t.opsec === "reference").map(t => t.id));
  return links.filter(l => ok.has(l.id));
}

// Clean up one pasted value: drop the quotes, brackets and sentence punctuation around it
// (a full stop, comma, "!" or "?" at the end), then undo common defanging:
// "hxxps[:]//evil[.]com." → "https://evil.com". A trailing ":" is kept (IPv6 "fe80::").
export function refang(raw) {
  return raw.trim()
    .replace(/^[<"'`(\[{]+|[>"'`)\]},;.!?]+$/g, "")
    .replace(/\[:\/\/\]/g, "://")
    .replace(/\[:\]/g, ":")
    .replace(/\[\/\]/g, "/")
    .replace(/\b(hxxp|hxtp|h\*\*p|meow)(s?):\/\//gi, (m, a, sec) => "http" + sec.toLowerCase() + "://")
    .replace(/\bfxp:\/\//gi, "ftp://")
    .replace(/\s*[\[\(\{]\s*(\.|dot)\s*[\]\)\}]\s*/gi, ".")
    .replace(/\s*[\[\(\{]\s*(@|at)\s*[\]\)\}]\s*/gi, "@")
    .replace(/\\\./g, ".");
}
export function defang(v, type) {
  if (type === "url") return v.replace(/^http/i, "hxxp").replace(/\./g, "[.]");
  if (["ipv4","ipv6","domain","email"].includes(type)) return v.replace(/\./g, "[.]").replace(/@/g, "[@]");
  return v;
}
// Defang a detected indicator; an "internal" or "wrapped" one is defanged as what it looks like (URL, domain, email).
export function defangHit(hit) {
  return defang(hit.value, hit.kind || hit.type);
}
export function isIPv4(v) {
  const m = v.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  return !!m && m.slice(1).every(o => +o <= 255 && String(+o) === o);
}
export function isIPv6(v) {
  if (!v.includes(":") || !/^[0-9a-f:.]+$/i.test(v)) return false;
  try { new URL(`http://[${v}]/`); return true; } catch(e) { return false; }
}
export function isDomain(v) { return /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/i.test(v); }
export function privateIPv4(v) {
  const [a, b] = v.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || a >= 224 ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}
// Private and reserved IPv6: unspecified (::), loopback (::1), unique local (fc00::/7),
// link-local and old site-local (fe80::/9), multicast (ff00::/8), and IPv4-mapped private
// addresses (::ffff:10.0.0.1). Like privateIPv4, documentation ranges (2001:db8::/32) are left alone.
export function privateIPv6(v) {
  const g = ipv6Groups(v);
  if (!g) return false;
  if (g.slice(0, 7).every(x => x === 0) && g[7] <= 1) return true;
  if ((g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xff80) === 0xfe80 || (g[0] & 0xff00) === 0xff00) return true;
  if (g.slice(0, 5).every(x => x === 0) && g[5] === 0xffff) return privateIPv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  return false;
}
function ipv6Groups(v) {
  let h;
  try { h = new URL(`http://[${v}]/`).hostname.slice(1, -1); } catch(e) { return null; }   // normalised; an embedded IPv4 becomes hex
  const [head, tail] = h.includes("::") ? h.split("::") : [h, null];
  const a = head ? head.split(":") : [], b = tail ? tail.split(":") : [];
  const parts = tail === null ? a : [...a, ...Array(8 - a.length - b.length).fill("0"), ...b];
  return parts.length === 8 ? parts.map(p => parseInt(p, 16)) : null;
}

// Does this name end in a real public domain ending (IANA's list, in tlds.js)?
// home.arpa is reserved for home networks, so it isn't public although .arpa is a real ending.
export function isPublicName(host) {
  const h = host.toLowerCase();
  if (h === "home.arpa" || h.endsWith(".home.arpa")) return false;
  return h.includes(".") && TLDS.has(h.split(".").pop());
}

// A domain, link or email that public tools can't know about and shouldn't be given:
// an internal or made-up name, or a link to a private address. Returns null if it's public.
function notPublic(hit, host) {
  const base = { type: "internal", kind: hit.type, value: hit.value, host };
  if (!host) return { ...base, why: "local" };                     // file:///C:/Users/… and the like
  if (isIPv4(host)) return privateIPv4(host) ? { ...base, why: "ip" } : null;
  if (isIPv6(host)) return privateIPv6(host) ? { ...base, why: "ip" } : null;
  if (isPublicName(host)) return null;
  return { ...base, why: "name", ending: /(^|\.)home\.arpa$/.test(host) ? "home.arpa" : host.split(".").pop() };
}

// ── Link-protection wrappers ──
// Microsoft Safe Links, Google redirects and Proofpoint URL Defense keep the real link
// inside their own address, so it's decoded here, in the browser: nothing is sent anywhere.
// Lookups then go to the real link. The wrapped link itself is never looked up: it can
// identify the person the email was sent to, and opening it goes through the vendor.
// Mimecast keeps the real link on its own servers; at most its address shows the domain.

// Proofpoint URL Defense v3: "*" stands for one character and "**X" for a run of
// characters, taken in order from the base64 block after "__;" (Proofpoint's own
// decoder: run length 2 for "A", 3 for "B", … up to "_").
const V3_RUNS = Object.fromEntries([..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"].map((c, i) => [c, i + 2]));
function base64UrlText(s) {
  let b = s.replace(/-/g, "+").replace(/_/g, "/");
  while (b.length % 4) b += "=";
  return new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0)));
}
// &amp; goes last: decoding it first would turn "&amp;lt;" into "<" instead of "&lt;".
function unescapeHtml(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}
function safeDecode(s) {
  try { return decodeURIComponent(s); } catch(e) { return s; }
}
function proofpoint(full, path) {
  const v3 = full.match(/\/v3\/__(.+?)__;(.*?)!/);
  if (v3) {
    const chars = Array.from(base64UrlText(v3[2]));
    let i = 0;
    return safeDecode(v3[1]).replace(/\*(\*.)?/g, tok => {
      if (tok === "*") return chars[i++] ?? "";
      const n = V3_RUNS[tok[2]] ?? 0;
      const run = chars.slice(i, i + n).join("");
      i += n;
      return run;
    });
  }
  const v2 = path.startsWith("/v2/") && full.match(/[?&]u=(.+?)&[dc]=/);
  if (v2) return unescapeHtml(safeDecode(v2[1].replace(/-/g, "%").replace(/_/g, "/")));
  const v1 = path.startsWith("/v1/") && full.match(/[?&]u=(.+?)&k=/);
  if (v1) return unescapeHtml(safeDecode(v1[1]));
  return null;
}

// What's inside a protection wrapper: { by, url } when the real link can be read,
// { by, url: null, domain } when it can't (domain only if the wrapper shows one), or null.
export function unwrapLink(full) {
  let u;
  try { u = new URL(full); } catch(e) { return null; }
  const host = u.hostname.toLowerCase(), param = k => u.searchParams.get(k);
  if (/(^|\.)safelinks\.protection\.outlook\.com$/.test(host) ||
      (host === "statics.teams.cdn.office.net" && /\/safelinks\//i.test(u.pathname))) {
    return { by: "Microsoft Safe Links", url: param("url") || null };
  }
  if (/^(www\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(host) && u.pathname === "/url") {
    const url = param("q") || param("url");
    return url && /^[a-z][a-z0-9+.-]*:\//i.test(url) ? { by: "Google redirect", url } : null;
  }
  if (host === "urldefense.proofpoint.com" || host === "urldefense.com") {
    let url = null;
    try { url = proofpoint(full, u.pathname); } catch(e) {}
    return { by: "Proofpoint URL Defense", url };
  }
  if ((/^protect(-[a-z]+)?\.mimecast\.com$/.test(host) || /(^|\.)mimecastprotect\.com$/.test(host)) && u.pathname.startsWith("/s/")) {
    const d = (param("domain") || "").toLowerCase();
    return { by: "Mimecast", url: null, domain: isDomain(d) ? d : null };
  }
  return null;
}

export function detect(v, depth = 0) {
  if (/^CVE-\d{4}-\d{4,}$/i.test(v)) return { type: "cve", value: v.toUpperCase() };
  // An autonomous system number (AS15169, ASN15169). 0 and 4294967295 are reserved, so not looked up.
  const asn = /^ASN?(\d{1,10})$/i.exec(v);
  if (asn) return +asn[1] >= 1 && +asn[1] <= 4294967294 ? { type: "asn", value: "AS" + (+asn[1]) } : null;
  // A MITRE ATT&CK technique (T1059), sub-technique (T1059.001), group (G0007) or software (S0002).
  // Checked before domains, so T1059.001 isn't mistaken for a file name.
  if (/^(?:T\d{4}(?:\.\d{3})?|G\d{4}|S\d{4})$/i.test(v)) return { type: "attack", value: v.toUpperCase() };
  if (/^[a-f0-9]{32}$/i.test(v)) return { type: "md5", value: v.toLowerCase() };
  if (/^[a-f0-9]{40}$/i.test(v)) return { type: "sha1", value: v.toLowerCase() };
  if (/^[a-f0-9]{64}$/i.test(v)) return { type: "sha256", value: v.toLowerCase() };
  if (isIPv4(v)) return { type: "ipv4", value: v };
  if (isIPv6(v)) return { type: "ipv6", value: v.toLowerCase() };
  // host:port, as in firewall and proxy logs: look up the host and note the port.
  const hostPort = depth < 3 && v.match(/^([^\s:\/@]+):(\d{1,5})$/);
  if (hostPort && +hostPort[2] <= 65535 && (isIPv4(hostPort[1]) || isDomain(hostPort[1]))) {
    const inner = detect(hostPort[1], depth + 1);
    if (inner) return { ...inner, port: hostPort[2] };
  }
  if (/^[^\s@]+@[^\s@]+$/.test(v) && isDomain(v.split("@")[1])) {
    const hit = { type: "email", value: v };
    return notPublic(hit, v.split("@")[1].toLowerCase()) || hit;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) || (/^[^\s\/]+\/\S*/.test(v) && isDomain(v.split("/")[0]))) {
    const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : "http://" + v;
    let hit = null;
    try {
      const u = new URL(full);
      hit = { type: "url", value: full, host: u.hostname.replace(/^\[|\]$/g, "") };
    } catch(e) {}
    if (hit) {
      // A protection wrapper: look up the link inside (up to 3 wrappers deep), never the wrapper.
      const w = unwrapLink(full);
      if (w) {
        const innerRaw = w.url ? w.url.trim().replace(/^(https?):\/(?!\/)/i, "$1://") : "";   // v3 links sometimes have "https:/"
        const inner = innerRaw && depth < 3 ? detect(innerRaw, depth + 1) : null;
        if (inner) return { ...inner, via: [w.by, ...(inner.via || [])], wrapped: full };
        return { type: "wrapped", kind: "url", value: full, host: hit.host, by: w.by, decoded: !!w.url, domain: w.domain || null };
      }
      return notPublic(hit, hit.host) || hit;
    }
  }
  if (isDomain(v)) {
    const hit = { type: "domain", value: v.toLowerCase().replace(/\.$/, "") };
    return notPublic(hit, hit.value) || hit;
  }
  return null;
}

// Bulk lookup: split pasted text into indicators (one per line, or separated by
// commas, semicolons or spaces), so a list or a sentence from a ticket both work.
// Defanged forms are re-fanged first, so "evil [.] com" stays one indicator.
// Duplicates are dropped. A semicolon inside a link (Proofpoint's "__;") doesn't split it.
// Log fields like "src=10.0.0.5" are read as their value. Plain words, numbers and labels
// ("clicked", "SHA256", "443", "IP:", "e.g.") are only counted (words); anything with an
// indicator's punctuation (. @ : / \) that still wasn't recognised is listed (unknown),
// so a mistyped indicator such as "1.2.3" doesn't go unnoticed.
const PLAIN_WORD = /^(?:[^.@:\/\\]{1,20}:?|(?:[a-z]\.)+[a-z]?)$/i;
export function splitIndicators(raw, max = 50) {
  const tokens = refang(raw).split(/[\s,]+/)
    .flatMap(t => /:\/\//.test(t) ? [t] : t.split(";"))
    .map(t => refang(refang(t).replace(/^[a-z][\w.-]{0,30}=(?=\S)/i, ""))).filter(Boolean);
  const seen = new Set(), hits = [], unknown = [];
  let more = 0, words = 0;
  for (const t of tokens) {
    const hit = detect(t);
    if (!hit && PLAIN_WORD.test(t)) { words++; continue; }
    const key = hit ? hit.type + " " + hit.value : "? " + t;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!hit) { unknown.push(t); continue; }
    if (hits.length >= max) { more++; continue; }
    hits.push(hit);
  }
  return { tokens: tokens.length, hits, unknown, more, words };
}

// ── Favourites first (item 6) ──
// The user's starred tools move to the front of a group of lookup buttons; the rest keep
// lookupOrder. favIds is a Set of tool ids (kept in the user's own browser).
export function favouritesFirst(links, favIds) {
  return [...links.filter(l => favIds.has(l.id)), ...links.filter(l => !favIds.has(l.id))];
}

// ── "Copy as table" (item 6) ──
// What to call an indicator ("Domain (not public)" for an internal one) and what to note about it.
export function hitLabel(hit) {
  return hit.type === "internal" ? `${TYPE_LABEL[hit.kind] || "Name"} (not public)` : TYPE_LABEL[hit.type];
}
export function hitNote(hit) {
  const notes = [];
  if (hit.type === "internal") notes.push("not public, no lookups");
  if (hit.type === "wrapped") notes.push(hit.decoded ? "protected link" : "protected link, real link not readable");
  if ((hit.type === "ipv4" && privateIPv4(hit.value)) || (hit.type === "ipv6" && privateIPv6(hit.value))) notes.push("private address");
  if (hit.via) notes.push(`unwrapped from ${hit.via.join(" → ")}`);
  if (hit.port) notes.push(`port ${hit.port} left out`);
  return notes.join("; ");
}
// A Markdown table of indicators for a ticket: type, defanged value, note. Values are never
// shortened. A backslash or | in a value is escaped so it can't break the table.
export function markdownTable(hits) {
  const cell = s => String(s).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  return ["| Type | Indicator (defanged) | Note |", "|---|---|---|",
    ...hits.map(h => `| ${cell(hitLabel(h))} | ${cell(defangHit(h))} | ${cell(hitNote(h))} |`)].join("\n");
}

// ── "Report a problem" (item 11) ──
// The link on each tool's card: a new issue from the "Report a problem" form with the tool
// filled in. GitHub only pre-fills text fields this way (title and the "tool" input).
export const REPO_URL = "https://github.com/Tatey6/OSINT---Cyber-Tools";
export const REPORT_TEMPLATE = "report-problem.yml";
export function reportProblemUrl(tool) {
  const q = { template: REPORT_TEMPLATE, title: `Problem: ${tool.name}`, tool: `${tool.name} (${tool.id})` };
  return `${REPO_URL}/issues/new?` + Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}

// ── Views in the address (item 13) ──
// Only the sidebar filter goes in the address, e.g. …/#cat=malware or #cat=lookup-hash, so a view can be
// linked or bookmarked. Never an indicator or a search: those stay on the page. The part after # is never
// sent to GitHub's servers.
export function catFromHash(hash) {
  const m = /^#cat=([a-z0-9-]{1,40})$/i.exec(String(hash || ""));
  return m ? m[1].toLowerCase() : null;
}
export function hashForCat(cat) { return cat && cat !== "all" ? `#cat=${cat}` : ""; }
// "By lookup type" filter: tools with a lookup button for that kind of indicator (ip, domain, url, hash, email, cve).
export function hasLookup(tool, type) { return !!(tool && tool.lookups && typeof tool.lookups === "object" && tool.lookups[type]); }
