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

import { TLDS, TLDS_UPDATED } from "./tlds.js?v=20261130";
export { TLDS_UPDATED };

export const LOOKUP_KEY = { ipv4:"ip", ipv6:"ip", domain:"domain", url:"url", md5:"hash", sha1:"hash", sha256:"hash", email:"email", cve:"cve" };
export const TYPE_LABEL = { ipv4:"IPv4 address", ipv6:"IPv6 address", domain:"Domain", url:"URL", md5:"MD5 hash", sha1:"SHA-1 hash", sha256:"SHA-256 hash", email:"Email address", cve:"CVE", internal:"Not public" };

export function fillTemplate(tpl, value, type) {
  const E = encodeURIComponent;
  const parts = { value, enc: E(value), enc2: E(E(value)), hashtype: type, cveyear: "", cvenum: "" };
  if (type === "cve") { parts.cveyear = value.split("-")[1]; parts.cvenum = value.replace(/^CVE-/, ""); }
  return tpl.replace(/\{(value|enc2|enc|hashtype|cveyear|cvenum)\}/g, (m, k) => parts[k]);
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

export function refang(raw) {
  return raw.trim()
    .replace(/^[<"'`(\[]+|[>"'`),;\]]+$/g, "")
    .replace(/\b(hxxp|hxtp|h\*\*p|meow)(s?):\/\//gi, (m, a, sec) => "http" + sec + "://")
    .replace(/\bfxp:\/\//gi, "ftp://")
    .replace(/\s*[\[\(\{]\s*(\.|dot)\s*[\]\)\}]\s*/gi, ".")
    .replace(/\s*[\[\(\{]\s*(@|at)\s*[\]\)\}]\s*/gi, "@")
    .replace(/\[:\]/g, ":")
    .replace(/\[\/\]/g, "/")
    .replace(/\\\./g, ".");
}
export function defang(v, type) {
  if (type === "url") return v.replace(/^http/i, "hxxp").replace(/\./g, "[.]");
  if (["ipv4","ipv6","domain","email"].includes(type)) return v.replace(/\./g, "[.]").replace(/@/g, "[@]");
  return v;
}
// Defang a detected indicator; an "internal" one is defanged as what it looks like (URL, domain, email).
export function defangHit(hit) {
  return defang(hit.value, hit.type === "internal" ? hit.kind : hit.type);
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

export function detect(v) {
  if (/^CVE-\d{4}-\d{4,}$/i.test(v)) return { type: "cve", value: v.toUpperCase() };
  if (/^[a-f0-9]{32}$/i.test(v)) return { type: "md5", value: v.toLowerCase() };
  if (/^[a-f0-9]{40}$/i.test(v)) return { type: "sha1", value: v.toLowerCase() };
  if (/^[a-f0-9]{64}$/i.test(v)) return { type: "sha256", value: v.toLowerCase() };
  if (isIPv4(v)) return { type: "ipv4", value: v };
  if (isIPv6(v)) return { type: "ipv6", value: v.toLowerCase() };
  if (/^[^\s@]+@[^\s@]+$/.test(v) && isDomain(v.split("@")[1])) {
    const hit = { type: "email", value: v };
    return notPublic(hit, v.split("@")[1].toLowerCase()) || hit;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) || (/^[^\s\/]+\/\S*/.test(v) && isDomain(v.split("/")[0]))) {
    const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : "http://" + v;
    try {
      const u = new URL(full);
      const hit = { type: "url", value: full, host: u.hostname.replace(/^\[|\]$/g, "") };
      return notPublic(hit, hit.host) || hit;
    } catch(e) {}
  }
  if (isDomain(v)) {
    const hit = { type: "domain", value: v.toLowerCase().replace(/\.$/, "") };
    return notPublic(hit, hit.value) || hit;
  }
  return null;
}

// Bulk lookup: split pasted text into indicators (one per line, or separated by
// commas, semicolons or spaces). Defanged forms are re-fanged first, so
// "evil [.] com" stays one indicator. Duplicates are dropped.
export function splitIndicators(raw, max = 50) {
  const tokens = refang(raw).split(/[\s,;]+/).map(t => refang(t)).filter(Boolean);
  const seen = new Set(), hits = [], unknown = [];
  let more = 0;
  for (const t of tokens) {
    const hit = detect(t);
    const key = hit ? hit.type + " " + hit.value : "? " + t;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!hit) { unknown.push(t); continue; }
    if (hits.length >= max) { more++; continue; }
    hits.push(hit);
  }
  return { tokens: tokens.length, hits, unknown, more };
}
