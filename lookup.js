// SpotLight lookup logic, shared by the site (app.js) and the monthly
// lookup check (.github/scripts/check-lookups.mjs), so the two can't drift apart.
// Pure functions only: no page, no network.
//
// Lookup links come from each tool's "lookups" in tools.json.
// They're passive only: every link searches the tool's existing data, and
// nothing here makes a tool scan or visit the indicator.

export const LOOKUP_KEY = { ipv4:"ip", ipv6:"ip", domain:"domain", url:"url", md5:"hash", sha1:"hash", sha256:"hash", email:"email", cve:"cve" };
export const TYPE_LABEL = { ipv4:"IPv4 address", ipv6:"IPv6 address", domain:"Domain", url:"URL", md5:"MD5 hash", sha1:"SHA-1 hash", sha256:"SHA-256 hash", email:"Email address", cve:"CVE" };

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
export function detect(v) {
  if (/^CVE-\d{4}-\d{4,}$/i.test(v)) return { type: "cve", value: v.toUpperCase() };
  if (/^[a-f0-9]{32}$/i.test(v)) return { type: "md5", value: v.toLowerCase() };
  if (/^[a-f0-9]{40}$/i.test(v)) return { type: "sha1", value: v.toLowerCase() };
  if (/^[a-f0-9]{64}$/i.test(v)) return { type: "sha256", value: v.toLowerCase() };
  if (isIPv4(v)) return { type: "ipv4", value: v };
  if (isIPv6(v)) return { type: "ipv6", value: v.toLowerCase() };
  if (/^[^\s@]+@[^\s@]+$/.test(v) && isDomain(v.split("@")[1])) return { type: "email", value: v };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) || (/^[^\s\/]+\/\S*/.test(v) && isDomain(v.split("/")[0]))) {
    const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : "http://" + v;
    try { const u = new URL(full); return { type: "url", value: full, host: u.hostname.replace(/^\[|\]$/g, "") }; } catch(e) {}
  }
  if (isDomain(v)) return { type: "domain", value: v.toLowerCase().replace(/\.$/, "") };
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
