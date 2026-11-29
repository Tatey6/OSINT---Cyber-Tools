// SpotLight app code (moved out of index.html, upgrade step 5).
// The tool list lives in tools.json. This page loads it on start-up, so the
// list can be edited (by hand or by the suggestion pipeline) without touching code.
let TOOLS = [];
let CATEGORIES = [];
let TAG_LABEL = {};
let LOOKUP_ORDER = {};

const OPSEC_LABEL = { public:"Submissions public", active:"Contacts target", passive:"Passive lookup", reference:"Reference" };
const LS_KEY = "cyber-tools-favs";
const NOTES_KEY = "cyber-tools-notes";
const RECENT_KEY = "cyber-tools-recent";
const VIEW_KEY = "cyber-tools-view";
const THEME_KEY = "cyber-tools-theme";
const DATA_VERSION_KEY = "cyber-tools-data-version";
const RECENT_MAX = 8;

function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch(e) { return fallback; }
}
function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch(e) {}
}
function esc(str) {
  return String(str).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}
function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch(e) { return url; }
}
function toolById(id) { return TOOLS.find(t => t.id === id) || null; }

// Favourites, notes and recently used are keyed by each tool's permanent id,
// so renaming a tool in tools.json never loses anyone's data.
let favs = new Set();
let notes = {};
let recent = [];
let view = load(VIEW_KEY, "grid") === "list" ? "list" : "grid";
let activeCat = "all";
let searchQ = "";
let editing = null;
let draft = "";
let toastTimer = null;
let ready = false;

const grid = document.getElementById("grid");
const searchBox = document.getElementById("search");
const pivotInput = document.getElementById("pivot-input");

// Older versions stored tool names. Map any name to its id; leave ids and unknown entries alone.
function toId(key) {
  if (typeof key !== "string") return null;
  if (toolById(key)) return key;
  const byName = TOOLS.find(t => t.name === key);
  return byName ? byName.id : key;
}
function loadUserData() {
  const rawFavs = load(LS_KEY, []);
  favs = new Set((Array.isArray(rawFavs) ? rawFavs : []).map(toId).filter(Boolean));
  const rawNotes = load(NOTES_KEY, {});
  notes = {};
  if (rawNotes && typeof rawNotes === "object" && !Array.isArray(rawNotes)) {
    for (const [k, v] of Object.entries(rawNotes)) if (typeof v === "string" && v.trim()) notes[toId(k)] = v;
  }
  const rawRecent = load(RECENT_KEY, []);
  recent = (Array.isArray(rawRecent) ? rawRecent : [])
    .filter(x => x && typeof x.at === "number" && (typeof x.id === "string" || typeof x.name === "string"))
    .map(x => ({ id: toId(x.id || x.name), at: x.at }));
  if (load(DATA_VERSION_KEY, 1) < 2) {
    store(LS_KEY, [...favs]); store(NOTES_KEY, notes); store(RECENT_KEY, recent); store(DATA_VERSION_KEY, 2);
  }
}

// ══════════ Counts ══════════
function inView(t, cat) {
  if (cat === "all") return true;
  if (cat === "favourites") return favs.has(t.id);
  if (cat === "notes") return !!notes[t.id];
  if (cat === "passive") return t.opsec === "passive" || t.opsec === "reference";
  return t.cats.includes(cat);
}
function countFor(cat) { return TOOLS.filter(t => inView(t, cat)).length; }
function updateCounts() {
  document.querySelectorAll(".filter-btn").forEach(b => { b.querySelector(".count").textContent = countFor(b.dataset.cat); });
  document.getElementById("fav-meta-count").textContent = countFor("favourites");
  document.getElementById("note-meta-count").textContent = countFor("notes");
  document.getElementById("total-count").textContent = TOOLS.length;
}

// ══════════ Favourites & notes ══════════
function toggleFav(id) {
  if (favs.has(id)) { favs.delete(id); showToast("Removed from favourites"); }
  else { favs.add(id); showToast("Added to favourites", "star"); }
  store(LS_KEY, [...favs]);
  updateCounts();
  render();
}
function openNote(id) { editing = id; draft = notes[id] || ""; render(); }
function closeNote() { editing = null; draft = ""; render(); }
function commitNote(id, text) {
  const clean = text.trim();
  const had = !!notes[id];
  if (clean) notes[id] = clean; else delete notes[id];
  store(NOTES_KEY, notes);
  editing = null; draft = "";
  updateCounts();
  render();
  showToast(clean ? "Note saved" : (had ? "Note removed" : "Nothing to save"));
}

// ══════════ Render ══════════
const ICON = {
  star: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M8 2.5l1.545 3.13 3.455.502-2.5 2.437.59 3.44L8 10.385l-3.09 1.624.59-3.44L3 6.132l3.455-.502L8 2.5z"/></svg>`,
  note: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M11.5 2.5l2 2L6 12l-2.75.75L4 10l7.5-7.5z"/><path d="M10 4l2 2"/></svg>`,
  copy: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M3 11V3a1 1 0 011-1h8"/></svg>`,
  open: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6 3H3a1 1 0 00-1 1v9a1 1 0 001 1h9a1 1 0 001-1v-3"/><path d="M9 2h5v5"/><path d="M14 2L8 8"/></svg>`,
};

function render() {
  if (!ready) return;
  const q = searchQ.trim().toLowerCase();
  renderRecent();
  const openTa = grid.querySelector(".note-editor textarea");
  if (openTa) draft = openTa.value;
  const focusedCard = document.activeElement && document.activeElement.closest ? document.activeElement.closest(".tool-card") : null;
  const refocusId = focusedCard ? focusedCard.dataset.card : null;

  const filtered = TOOLS.filter(t => {
    const hay = (t.name + " " + t.desc + " " + host(t.url) + " " + (notes[t.id] || "") + " " + t.tags.join(" ")).toLowerCase();
    return inView(t, activeCat) && (!q || hay.includes(q));
  });
  if (activeCat !== "favourites") filtered.sort((a, b) => (favs.has(a.id) ? 0 : 1) - (favs.has(b.id) ? 0 : 1));

  const activeBtn = document.querySelector(`.filter-btn[data-cat="${activeCat}"] .label`);
  document.getElementById("filter-label").textContent = activeBtn ? activeBtn.textContent.trim() : "All tools";
  document.getElementById("shown-count").textContent = filtered.length;
  grid.classList.toggle("is-list", view === "list");

  if (!filtered.length) {
    const msg = activeCat === "favourites" && !q ? "No favourites yet. Star a tool to keep it here."
      : activeCat === "notes" && !q ? "No notes yet. Use the pencil on any tool to add one."
      : `Nothing matches “${esc(searchQ.trim() || activeCat)}”. Try clearing the search or picking another category.`;
    grid.innerHTML = `<div class="empty-state" role="status"><p>${msg}</p></div>`;
    return;
  }

  grid.innerHTML = filtered.map(t => {
    const isFav = favs.has(t.id);
    const note = notes[t.id] || "";
    const isEditing = editing === t.id;
    const n = esc(t.name);
    const id = esc(t.id);
    const noteBlock = isEditing
      ? `<div class="note-editor">
          <textarea data-id="${id}" aria-label="Notes for ${n}" placeholder="What is it good for? Any limits? e.g. best for quick hash lookups, needs a free login for bulk…">${esc(draft)}</textarea>
          <div class="note-editor-row">
            <span class="note-hint">Ctrl+Enter to save · Esc to cancel</span>
            ${note ? `<button class="btn small danger note-delete" data-id="${id}">Delete</button>` : ""}
            <button class="btn small note-cancel">Cancel</button>
            <button class="btn small primary note-save" data-id="${id}">Save note</button>
          </div>
        </div>`
      : note ? `<button class="tool-note" data-id="${id}" title="Edit note">${esc(note)}</button>` : "";
    return `
    <div class="tool-card op-${esc(t.opsec)}${isFav ? " is-fav" : ""}${note ? " has-note" : ""}${isEditing ? " is-editing" : ""}" role="listitem" tabindex="0" data-card="${id}" aria-label="${n}">
      <div class="card-head">
        <div class="card-title">
          <h3 class="tool-name">${n}</h3>
          <span class="tool-domain">${esc(host(t.url))}</span>
        </div>
        <div class="card-actions">
          <button class="btn-icon note-btn${note ? " has-note" : ""}" data-id="${id}" title="${note ? "Edit note" : "Add note"}" aria-label="${note ? "Edit" : "Add"} note for ${n}">${ICON.note}</button>
          <button class="btn-icon copy-btn" data-url="${esc(t.url)}" title="Copy URL" aria-label="Copy URL for ${n}">${ICON.copy}</button>
          <a class="btn-icon open-btn" data-tool="${id}" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer" title="Open ${n}" aria-label="Open ${n} in a new tab">${ICON.open}</a>
          <button class="btn-icon star-btn${isFav ? " starred" : ""}" data-id="${id}" title="${isFav ? "Remove from favourites" : "Add to favourites"}" aria-label="${isFav ? "Remove" : "Add"} ${n} ${isFav ? "from" : "to"} favourites" aria-pressed="${isFav}">${ICON.star}</button>
        </div>
      </div>
      <p class="tool-desc">${esc(t.desc)}</p>
      <div class="opsec"><span class="opsec-badge">${OPSEC_LABEL[t.opsec]}</span>${t.opsecNote ? `<span class="opsec-note">${esc(t.opsecNote)}</span>` : ""}</div>
      ${noteBlock}
      <div class="card-tags">${t.tags.map(tag => `<span class="tag">${esc(TAG_LABEL[tag] || tag)}</span>`).join("")}</div>
    </div>`;
  }).join("");

  if (editing) {
    const ta = grid.querySelector(".note-editor textarea");
    if (ta && document.activeElement !== searchBox) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  } else if (refocusId) {
    const card = cardById(refocusId);
    if (card) card.focus({ preventScroll: true });
  }
}
function cardById(id) {
  return [...grid.querySelectorAll(".tool-card")].find(c => c.dataset.card === id) || null;
}

// ══════════ Recently used ══════════
function recordUse(id) {
  if (!toolById(id)) return;
  recent = [{ id, at: Date.now() }, ...recent.filter(r => r.id !== id)].slice(0, RECENT_MAX);
  store(RECENT_KEY, recent);
  renderRecent();
}
function timeAgo(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}d ago` : `${Math.round(d / 30)}mo ago`;
}
function renderRecent() {
  const box = document.getElementById("recent");
  const items = recent.map(r => ({ r, t: toolById(r.id) })).filter(x => x.t);
  const show = ready && items.length && activeCat === "all" && !searchQ.trim();
  box.hidden = !show;
  if (!show) return;
  box.innerHTML = `
    <div class="recent-head">
      <span class="recent-title">Recently used</span>
      <button class="recent-clear" type="button" id="recent-clear">Clear</button>
    </div>
    <div class="recent-list">${items.map(({ r, t }) => `
      <a class="recent-chip op-${esc(t.opsec)}" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer" data-tool="${esc(t.id)}" title="${esc(OPSEC_LABEL[t.opsec] || "")}">
        <span class="recent-dot" aria-hidden="true"></span>${esc(t.name)}<span class="recent-when">${timeAgo(r.at)}</span>
      </a>`).join("")}
    </div>`;
}

// ══════════ Events: search, filters, cards ══════════
searchBox.addEventListener("input", e => { searchQ = e.target.value; render(); });

function selectFilter(btn) {
  document.querySelectorAll(".filter-btn").forEach(b => { b.classList.remove("active"); b.removeAttribute("aria-current"); });
  btn.classList.add("active");
  btn.setAttribute("aria-current", "true");
  activeCat = btn.dataset.cat;
  render();
}
document.querySelector(".sidebar").addEventListener("click", e => {
  const btn = e.target.closest(".filter-btn");
  if (btn) selectFilter(btn);
});

grid.addEventListener("click", e => {
  const starBtn = e.target.closest(".star-btn");
  if (starBtn) { toggleFav(starBtn.dataset.id); return; }
  const noteBtn = e.target.closest(".note-btn, .tool-note");
  if (noteBtn) { const id = noteBtn.dataset.id; if (editing === id) closeNote(); else openNote(id); return; }
  if (e.target.closest(".note-save")) { const ta = grid.querySelector(".note-editor textarea"); commitNote(ta.dataset.id, ta.value); return; }
  const del = e.target.closest(".note-delete");
  if (del) {
    const t = toolById(del.dataset.id);
    if (confirm(`Delete your note for ${t ? t.name : "this tool"}?`)) commitNote(del.dataset.id, "");
    return;
  }
  if (e.target.closest(".note-cancel")) { closeNote(); return; }
  const copyBtn = e.target.closest(".copy-btn");
  if (copyBtn) {
    copyText(copyBtn.dataset.url).then(() => {
      copyBtn.classList.add("copied");
      showToast("URL copied");
      setTimeout(() => copyBtn.classList.remove("copied"), 1800);
    });
  }
});
grid.addEventListener("keydown", e => {
  const ta = e.target.closest(".note-editor textarea");
  if (!ta) return;
  if (e.key === "Escape") { e.preventDefault(); closeNote(); }
  else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitNote(ta.dataset.id, ta.value); }
});

// ══════════ View, theme, data menu ══════════
function setView(v) {
  view = v;
  store(VIEW_KEY, v);
  document.getElementById("view-grid").setAttribute("aria-pressed", v === "grid");
  document.getElementById("view-list").setAttribute("aria-pressed", v === "list");
  render();
}
document.getElementById("view-grid").addEventListener("click", () => setView("grid"));
document.getElementById("view-list").addEventListener("click", () => setView("list"));

function currentTheme() {
  const set = document.documentElement.dataset.theme;
  if (set) return set;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
document.getElementById("theme-btn").addEventListener("click", () => {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch(e) {}
  showToast(next === "dark" ? "Dark theme" : "Light theme");
});

const dataMenu = document.getElementById("data-menu");
document.addEventListener("click", e => { if (dataMenu.open && !dataMenu.contains(e.target)) dataMenu.open = false; });

document.getElementById("export-btn").addEventListener("click", () => {
  const data = { app: "cyber-tools-index", version: 2, exported: new Date().toISOString(), favourites: [...favs], notes };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `cyber-tools-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  showToast("Backup downloaded");
});
document.getElementById("import-btn").addEventListener("click", () => document.getElementById("import-file").click());
document.getElementById("import-file").addEventListener("change", e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || typeof data !== "object" || (!data.notes && !data.favourites)) throw new Error("bad file");
      let n = 0, f = 0;
      // Backups from older versions use tool names; toId() maps them to ids.
      if (data.notes && typeof data.notes === "object") {
        for (const [k, v] of Object.entries(data.notes)) if (typeof v === "string" && v.trim()) { notes[toId(k)] = v.trim(); n++; }
      }
      if (Array.isArray(data.favourites)) data.favourites.forEach(x => { const id = toId(x); if (id && !favs.has(id)) { favs.add(id); f++; } });
      store(NOTES_KEY, notes); store(LS_KEY, [...favs]); updateCounts(); render();
      showToast(`Imported ${n} notes and ${f} new favourites`);
    } catch(err) {
      showToast("That file isn't a Cyber Tools backup");
    }
    e.target.value = "";
  };
  reader.readAsText(file);
});

// ══════════ Indicator lookup ══════════
// Lookup links come from each tool's "lookups" in tools.json.
// They're passive only: every link searches the tool's existing data, and
// nothing here makes a tool scan or visit the indicator.
const LOOKUP_KEY = { ipv4:"ip", ipv6:"ip", domain:"domain", url:"url", md5:"hash", sha1:"hash", sha256:"hash", email:"email", cve:"cve" };
const TYPE_LABEL = { ipv4:"IPv4 address", ipv6:"IPv6 address", domain:"Domain", url:"URL", md5:"MD5 hash", sha1:"SHA-1 hash", sha256:"SHA-256 hash", email:"Email address", cve:"CVE" };

function fillTemplate(tpl, value, type) {
  const E = encodeURIComponent;
  const parts = { value, enc: E(value), enc2: E(E(value)), hashtype: type, cveyear: "", cvenum: "" };
  if (type === "cve") { parts.cveyear = value.split("-")[1]; parts.cvenum = value.replace(/^CVE-/, ""); }
  return tpl.replace(/\{(value|enc2|enc|hashtype|cveyear|cvenum)\}/g, (m, k) => parts[k]);
}
function lookupsFor(type, value) {
  const key = LOOKUP_KEY[type];
  const out = [];
  for (const t of TOOLS) {
    let spec = t.lookups && t.lookups[key];
    if (!spec) continue;
    if (typeof spec === "string") spec = { url: spec };
    if (Array.isArray(spec.only) && !spec.only.includes(type)) continue;
    out.push({ id: t.id, label: spec.label || t.lookupLabel || t.name, href: fillTemplate(spec.url, value, type) });
  }
  // Hand-picked order from tools.json first; tools not listed keep file order after them.
  const order = LOOKUP_ORDER[key] || [];
  const rank = id => { const i = order.indexOf(id); return i === -1 ? order.length : i; };
  return out.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l.id) - rank(b.l.id) || a.i - b.i).map(x => x.l);
}

function refang(raw) {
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
function defang(v, type) {
  if (type === "url") return v.replace(/^http/i, "hxxp").replace(/\./g, "[.]");
  if (["ipv4","ipv6","domain","email"].includes(type)) return v.replace(/\./g, "[.]").replace(/@/g, "[@]");
  return v;
}
function isIPv4(v) {
  const m = v.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  return !!m && m.slice(1).every(o => +o <= 255 && String(+o) === o);
}
function isIPv6(v) {
  if (!v.includes(":") || !/^[0-9a-f:.]+$/i.test(v)) return false;
  try { new URL(`http://[${v}]/`); return true; } catch(e) { return false; }
}
function isDomain(v) { return /^(?=.{1,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/i.test(v); }
function privateIPv4(v) {
  const [a, b] = v.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || a >= 224 ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}
function detect(v) {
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

function pivotGroup(title, type, value) {
  const links = lookupsFor(type, value).map(l =>
    `<a class="pivot-link" href="${esc(l.href)}" target="_blank" rel="noopener noreferrer" data-tool="${esc(l.id)}">${esc(l.label)}${ICON.open}</a>`
  ).join("");
  return links ? `<div class="pivot-group"><div class="pivot-group-title">${title}</div><div class="pivot-links">${links}</div></div>` : "";
}
function hostGroup(h, label) {
  if (isIPv4(h)) return privateIPv4(h) ? "" : pivotGroup(`${label} IP <code>${esc(h)}</code>`, "ipv4", h);
  if (isIPv6(h)) return pivotGroup(`${label} IP <code>${esc(h)}</code>`, "ipv6", h);
  if (isDomain(h)) return pivotGroup(`${label} domain <code>${esc(h)}</code>`, "domain", h.toLowerCase());
  return "";
}

let pivotCurrent = null;
let lastPivotType = null;
function renderPivot() {
  const raw = pivotInput.value;
  const out = document.getElementById("pivot-out");
  document.getElementById("lookup").classList.toggle("has-value", !!raw);
  pivotCurrent = null;
  if (!raw.trim()) { out.innerHTML = ""; lastPivotType = null; return; }
  if (!ready) { out.innerHTML = `<div class="pivot-detect"><span>Loading tools…</span></div>`; return; }

  const clean = refang(raw);
  const hit = detect(clean);
  const type = hit ? hit.type : "none";
  out.classList.toggle("anim", type !== lastPivotType);   // animate only when the result type changes
  lastPivotType = type;

  if (!hit) {
    out.innerHTML = `<div class="pivot-detect"><span class="pivot-type bad">Not recognised</span>
      <span>Enter one IP, domain, URL, MD5/SHA-1/SHA-256 hash, email address or CVE ID.</span></div>`;
    return;
  }
  pivotCurrent = hit;
  const wasFanged = clean !== raw.trim();
  let html = `<div class="pivot-detect">
    <span class="pivot-type">${TYPE_LABEL[hit.type]}</span>
    <span class="pivot-value">${esc(hit.value)}</span>
    ${wasFanged ? `<span class="pivot-refanged">re-fanged from your input</span>` : ""}
    <button class="btn small" type="button" id="pivot-copy">Copy</button>
    ${["ipv4","ipv6","domain","url","email"].includes(hit.type) ? `<button class="btn small" type="button" id="pivot-copy-defanged">Copy defanged</button>` : ""}
  </div>`;
  if (hit.type === "ipv4" && privateIPv4(hit.value)) {
    html += `<p class="pivot-warn">This is a private or reserved address. Public tools have no data on it, so check your own logs and asset inventory instead.</p>`;
  } else if (hit.type === "ipv4" || hit.type === "ipv6") {
    html += pivotGroup("Look up this IP", hit.type, hit.value);
  } else if (hit.type === "domain") {
    html += pivotGroup("Look up this domain", hit.type, hit.value);
  } else if (hit.type === "url") {
    html += pivotGroup("Look up this exact URL", hit.type, hit.value);
    html += hostGroup(hit.host, "Look up its");
  } else if (["md5","sha1","sha256"].includes(hit.type)) {
    html += pivotGroup("Look up this file hash", hit.type, hit.value);
  } else if (hit.type === "email") {
    html += pivotGroup("Look up this email", hit.type, hit.value);
    html += hostGroup(hit.value.split("@")[1], "Look up the sender's");
  } else if (hit.type === "cve") {
    html += pivotGroup("Look up this CVE", hit.type, hit.value);
  }
  out.innerHTML = html;
}

function copyText(text) {
  const fallback = () => {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch(e) {}
    ta.remove();
  };
  return navigator.clipboard ? navigator.clipboard.writeText(text).catch(fallback) : Promise.resolve(fallback());
}

pivotInput.addEventListener("input", renderPivot);
pivotInput.addEventListener("keydown", e => { if (e.key === "Escape") { pivotInput.value = ""; renderPivot(); } });
document.getElementById("pivot-clear").addEventListener("click", () => { pivotInput.value = ""; renderPivot(); pivotInput.focus(); });
document.getElementById("pivot-out").addEventListener("click", e => {
  if (!pivotCurrent) return;
  if (e.target.id === "pivot-copy") copyText(pivotCurrent.value).then(() => showToast("Copied"));
  else if (e.target.id === "pivot-copy-defanged") copyText(defang(pivotCurrent.value, pivotCurrent.type)).then(() => showToast("Copied defanged"));
});

// ══════════ Keyboard shortcuts ══════════
const scDialog = document.getElementById("shortcuts");
function openShortcuts() { if (!scDialog.open) scDialog.showModal(); }
document.getElementById("shortcuts-btn").addEventListener("click", openShortcuts);
document.getElementById("footer-shortcuts").addEventListener("click", openShortcuts);
document.getElementById("sc-close").addEventListener("click", () => scDialog.close());
scDialog.addEventListener("click", e => { if (e.target === scDialog) scDialog.close(); });

function setFilter(cat) { const b = document.querySelector(`.filter-btn[data-cat="${cat}"]`); if (b) selectFilter(b); }
function focusFirstCard() { const c = grid.querySelector(".tool-card"); if (c) { c.focus(); c.scrollIntoView({ block: "nearest" }); } }
function gridColumns() { return Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length); }
function moveCard(from, step) {
  const cards = [...grid.querySelectorAll(".tool-card")];
  const next = cards[Math.min(cards.length - 1, Math.max(0, cards.indexOf(from) + step))];
  if (next) { next.focus(); next.scrollIntoView({ block: "nearest" }); }
}
function openTool(id) {
  const t = toolById(id);
  if (!t) return;
  window.open(t.url, "_blank", "noopener,noreferrer");
  recordUse(id);
}

document.addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || scDialog.open) return;
  const el = document.activeElement;

  if (el === searchBox) {
    if (e.key === "Escape") { e.preventDefault(); searchBox.value = ""; searchQ = ""; render(); searchBox.blur(); }
    else if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); focusFirstCard(); }
    return;
  }
  if (el === pivotInput) {
    if (e.key === "ArrowDown" || e.key === "Enter") { const link = document.querySelector(".pivot-link"); if (link) { e.preventDefault(); link.focus(); } }
    if (e.key === "Escape") pivotInput.blur();
    return;
  }
  if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;

  const card = el && el.closest ? el.closest(".tool-card") : null;
  if (card) {
    const id = card.dataset.card;
    const onCard = el === card;
    switch (e.key) {
      case "ArrowRight": case "j": e.preventDefault(); moveCard(card, 1); return;
      case "ArrowLeft":  case "k": e.preventDefault(); moveCard(card, -1); return;
      case "ArrowDown":  e.preventDefault(); moveCard(card, gridColumns()); return;
      case "ArrowUp":    e.preventDefault(); moveCard(card, -gridColumns()); return;
      case "o": e.preventDefault(); openTool(id); return;
      case "Enter": if (onCard) { e.preventDefault(); openTool(id); } return;
      case "s": e.preventDefault(); toggleFav(id); return;
      case "n": e.preventDefault(); openNote(id); return;
      case "c": { e.preventDefault(); const t = toolById(id); if (t) copyText(t.url).then(() => showToast("URL copied")); return; }
      case "Escape": e.preventDefault(); el.blur(); return;
    }
  }

  switch (e.key) {
    case "/": e.preventDefault(); searchBox.focus(); searchBox.select(); break;
    case "i": e.preventDefault(); pivotInput.focus(); pivotInput.select(); window.scrollTo({ top: 0, behavior: "smooth" }); break;
    case "?": e.preventDefault(); openShortcuts(); break;
    case "a": setFilter("all"); break;
    case "f": setFilter("favourites"); break;
    case "p": setFilter("passive"); break;
    case "v": setView(view === "grid" ? "list" : "grid"); break;
    case "Escape": if (dataMenu.open) dataMenu.open = false; break;
  }
});

function trackToolLink(e) {
  if (e.type === "auxclick" && e.button !== 1) return;
  const a = e.target.closest("a[data-tool]");
  if (a && a.dataset.tool) recordUse(a.dataset.tool);
}
["click", "auxclick"].forEach(ev => document.addEventListener(ev, trackToolLink));
document.getElementById("recent").addEventListener("click", e => {
  if (e.target.id === "recent-clear") {
    recent = [];
    try { localStorage.removeItem(RECENT_KEY); } catch(err) {}
    renderRecent();
    showToast("Recently used cleared");
  }
});
setInterval(renderRecent, 60000);

function showToast(msg, kind) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "show" + (kind === "star" ? " toast-star" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

// ══════════ Start ══════════
// Keep the page working even if one entry in tools.json is malformed:
// skip anything without the basics instead of breaking the whole list.
function cleanTools(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter(t =>
    t && typeof t.id === "string" && typeof t.name === "string" && /^https:\/\//.test(t.url || "") && !seen.has(t.id) && seen.add(t.id)
  ).map(t => ({
    ...t,
    desc: typeof t.desc === "string" ? t.desc : "",
    cats: Array.isArray(t.cats) ? t.cats : [],
    tags: Array.isArray(t.tags) ? t.tags : [],
    opsec: OPSEC_LABEL[t.opsec] ? t.opsec : "reference",
    opsecNote: typeof t.opsecNote === "string" ? t.opsecNote : "",
  }));
}
function buildCategoryButtons() {
  const list = document.getElementById("cat-list");
  list.insertAdjacentHTML("beforeend", CATEGORIES.map(c =>
    `<button class="filter-btn" data-cat="${esc(c.id)}"><span class="label">${esc(c.label)}</span><span class="count"></span></button>`
  ).join(""));
}
function showLoadError() {
  const local = location.protocol === "file:";
  grid.innerHTML = `<div class="empty-state is-error" role="alert">
    <p><strong>Couldn't load the tool list.</strong></p>
    <p>${local
      ? "Browsers block this page from reading tools.json when it's opened straight from your computer. Use the live site, or run a local web server in this folder."
      : "Check your connection and reload the page."}</p>
  </div>`;
  document.getElementById("shown-count").textContent = "0";
}

async function start() {
  document.getElementById("view-grid").setAttribute("aria-pressed", view === "grid");
  document.getElementById("view-list").setAttribute("aria-pressed", view === "list");
  let data;
  try {
    const res = await fetch("tools.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch(err) {
    console.error("Couldn't load tools.json:", err);
    showLoadError();
    return;
  }
  CATEGORIES = (Array.isArray(data.categories) ? data.categories : []).filter(c => c && typeof c.id === "string" && typeof c.label === "string");
  TAG_LABEL = Object.fromEntries(CATEGORIES.map(c => [c.id, c.label]));
  if (data.extraTags && typeof data.extraTags === "object") Object.assign(TAG_LABEL, data.extraTags);
  if (data.lookupOrder && typeof data.lookupOrder === "object") LOOKUP_ORDER = data.lookupOrder;
  TOOLS = cleanTools(data.tools);
  buildCategoryButtons();
  loadUserData();
  ready = true;
  updateCounts();
  render();
  if (pivotInput.value) renderPivot();
}
start();
