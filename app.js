// SpotLight app code (moved out of index.html, upgrade step 5).
import { TYPE_LABEL, TLDS_UPDATED, refang, defangHit, isIPv4, isIPv6, isDomain, isPublicName, privateIPv4, privateIPv6, detect, splitIndicators, passiveOnly, favouritesFirst, markdownTable, hitLabel, reportProblemUrl, catFromHash, hashForCat, hasLookup, lookupsFor as sharedLookupsFor } from "./lookup.js?v=20261219";
// The tool list lives in tools.json. This page loads it on start-up, so the
// list can be edited (by hand or by the suggestion pipeline) without touching code.
let TOOLS = [];
let CATEGORIES = [];
let TAG_LABEL = {};
let LOOKUP_ORDER = {};
let LINK_STATUS = { checked: null, tools: {} };   // from link-status.json, written by the weekly link check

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
  if (cat.startsWith("lookup-")) return hasLookup(t, cat.slice(7));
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
  if (pivotInput.value.trim()) renderPivot();   // starred tools move to the front of the lookup buttons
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
  flag: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 14.5V2"/><path d="M3.5 2.5h8.5l-2 3 2 3H3.5"/></svg>`,
  star: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M8 2.5l1.545 3.13 3.455.502-2.5 2.437.59 3.44L8 10.385l-3.09 1.624.59-3.44L3 6.132l3.455-.502L8 2.5z"/></svg>`,
  note: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M11.5 2.5l2 2L6 12l-2.75.75L4 10l7.5-7.5z"/><path d="M10 4l2 2"/></svg>`,
  copy: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M3 11V3a1 1 0 011-1h8"/></svg>`,
  open: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6 3H3a1 1 0 00-1 1v9a1 1 0 001 1h9a1 1 0 001-1v-3"/><path d="M9 2h5v5"/><path d="M14 2L8 8"/></svg>`,
};

// "Link OK · 30 Nov" on each card, from the weekly link check. Nothing shown until the first check.
const LINK_TEXT = { ok: "✓ Link OK", blocked: "Can't auto-check", moved: "⚠ Link moved", dead: "⚠ Link problem" };
const LINK_TITLE = {
  ok: "The weekly link check reached this tool's site.",
  blocked: "This site blocks automated checks, so the weekly link check couldn't confirm it.",
  moved: "The weekly link check found this tool now redirects to another site or a login page.",
  dead: "The weekly link check couldn't reach this tool's site, even after a retry.",
};
function linkStatusHtml(id) {
  const level = LINK_STATUS.tools[id];
  if (!LINK_TEXT[level] || !LINK_STATUS.checked) return "";
  const d = new Date(LINK_STATUS.checked + "T00:00:00Z");
  if (isNaN(d)) return "";
  const when = d.toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
  return `<span class="link-status ls-${level}" title="${LINK_TITLE[level]} Checked ${esc(LINK_STATUS.checked)}.">${LINK_TEXT[level]} · ${esc(when)}</span>`;
}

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
          <a class="btn-icon report-btn" href="${esc(reportProblemUrl(t))}" target="_blank" rel="noopener noreferrer" title="Report a problem with ${n}" aria-label="Report a problem with ${n} (opens a GitHub issue form)">${ICON.flag}</a>
          <a class="btn-icon open-btn" data-tool="${id}" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer" title="Open ${n}" aria-label="Open ${n} in a new tab">${ICON.open}</a>
          <button class="btn-icon star-btn${isFav ? " starred" : ""}" data-id="${id}" title="${isFav ? "Remove from favourites" : "Add to favourites"}" aria-label="${isFav ? "Remove" : "Add"} ${n} ${isFav ? "from" : "to"} favourites" aria-pressed="${isFav}">${ICON.star}</button>
        </div>
      </div>
      <p class="tool-desc">${esc(t.desc)}</p>
      <div class="opsec"><span class="opsec-badge">${OPSEC_LABEL[t.opsec]}</span>${t.opsecNote ? `<span class="opsec-note">${esc(t.opsecNote)}</span>` : ""}</div>
      ${noteBlock}
      <div class="card-tags">${t.tags.map(tag => `<span class="tag">${esc(TAG_LABEL[tag] || tag)}</span>`).join("")}${linkStatusHtml(t.id)}</div>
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
  showCatInAddress(activeCat);
  revealChip(btn);
  render();
  if (pivotInput.value.trim()) renderPivot();   // "Passive only" also filters the lookup buttons
}
// On a phone the filters are rows of chips that scroll sideways: bring the chosen one into sight
// (only the row scrolls, never the page).
function revealChip(btn) {
  const list = btn.closest(".filter-list");
  if (!list || list.scrollWidth <= list.clientWidth) return;
  const lr = list.getBoundingClientRect(), br = btn.getBoundingClientRect();
  if (br.left < lr.left || br.right > lr.right) list.scrollLeft += br.left - lr.left - 12;
}
// The chosen view goes in the address (…/#cat=malware) so it can be linked or bookmarked. Nothing else does.
function showCatInAddress(cat) {
  const h = hashForCat(cat);
  if (location.hash === h) return;
  try { history.replaceState(null, "", h || location.pathname + location.search); } catch(e) {}
}
function applyHashView() {
  if (!ready) return;
  const cat = catFromHash(location.hash);
  if (cat && cat !== activeCat) setFilter(cat);
}
window.addEventListener("hashchange", applyHashView);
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
// The lookup logic (indicator detection, refang/defang, filling lookup
// addresses) lives in lookup.js, shared with the monthly lookup check.
function lookupsFor(type, value) { return sharedLookupsFor(TOOLS, LOOKUP_ORDER, type, value); }

// Each lookup button carries its tool's OPSEC colour (dot), with the rating and note on hover.
// With "Passive only" on, buttons of tools rated public or active are left out and counted.
let passiveHidden = 0;
function pivotGroup(title, type, value) {
  const all = lookupsFor(type, value);
  const shown = favouritesFirst(activeCat === "passive" ? passiveOnly(all, TOOLS) : all, favs);   // starred tools first
  passiveHidden += all.length - shown.length;
  const links = shown.map(l => {
    const t = toolById(l.id);
    const op = t && OPSEC_LABEL[t.opsec] ? t.opsec : "reference";
    const tip = OPSEC_LABEL[op] + (t && t.opsecNote ? `: ${t.opsecNote}` : "");
    return `<a class="pivot-link op-${op}" href="${esc(l.href)}" target="_blank" rel="noopener noreferrer" data-tool="${esc(l.id)}" title="${esc(tip)}"><span class="pivot-dot" aria-hidden="true"></span>${favs.has(l.id) ? `<span class="pivot-fav" aria-hidden="true">★</span>` : ""}${esc(l.label)}<span class="visually-hidden"> (${favs.has(l.id) ? "favourite, " : ""}${OPSEC_LABEL[op]})</span>${ICON.open}</a>`;
  }).join("");
  return links ? `<div class="pivot-group"><div class="pivot-group-title">${title}</div><div class="pivot-links">${links}</div></div>` : "";
}
function countLinks(html) { return (html.match(/class="pivot-link /g) || []).length; }
function passiveNote() {
  if (activeCat !== "passive" || !passiveHidden) return "";
  const n = passiveHidden;
  return `<p class="pivot-warn is-info"><strong>Passive only</strong> is on, so ${n} button${n === 1 ? "" : "s"} for tools rated Submissions public or Contacts target ${n === 1 ? "is" : "are"} hidden. <button type="button" class="link-btn" id="pivot-show-all">Show all tools</button></p>`;
}
function hostGroup(h, label) {
  if (isIPv4(h)) return privateIPv4(h) ? "" : pivotGroup(`${label} IP <code>${esc(h)}</code>`, "ipv4", h);
  if (isIPv6(h)) return privateIPv6(h) ? "" : pivotGroup(`${label} IP <code>${esc(h)}</code>`, "ipv6", h);
  if (isDomain(h) && isPublicName(h)) return pivotGroup(`${label} domain <code>${esc(h)}</code>`, "domain", h.toLowerCase());
  return "";
}

// What to call an indicator: an internal one is named after what it looks like ("Domain (not public)").
function labelFor(hit) { return hitLabel(hit); }
const NO_BUTTONS = new Set(["internal", "wrapped"]);
// "unwrapped from Microsoft Safe Links": shown next to a link that was inside a protection wrapper.
function viaNote(hit) {
  return hit.via ? `<span class="pivot-refanged" title="The link inside was decoded in your browser; nothing was sent anywhere. The wrapped link itself isn't looked up: it can identify the person the email was sent to.">unwrapped from ${esc(hit.via.join(" → "))}</span>` : "";
}
// A protection wrapper whose real link can't be read here (Mimecast, or a damaged link).
function wrappedNote(hit) {
  const why = hit.by === "Mimecast"
    ? "Mimecast keeps the real link on its own servers, so it can't be unwrapped here."
    : `This is a ${esc(hit.by)} link, but the real link couldn't be read from it.`;
  let html = `<p class="pivot-warn">${why} The protected link itself isn't looked up: it can identify the person the email was sent to, and opening it goes through ${esc(hit.by.replace(/ (Safe Links|URL Defense|redirect)$/, ""))}. Look in your mail security console for where it leads.</p>`;
  if (hit.domain) html += hostGroup(hit.domain, "The link says it goes to this");
  return html;
}
function isPrivateIP(hit) {
  return (hit.type === "ipv4" && privateIPv4(hit.value)) || (hit.type === "ipv6" && privateIPv6(hit.value));
}
function listDate() {
  const d = new Date(TLDS_UPDATED + "T00:00:00Z");
  return isNaN(d) ? TLDS_UPDATED : d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
// Internal names, file names and links to private addresses: a warning instead of lookup buttons.
function notPublicNote(hit) {
  if (hit.why === "ip") return `<p class="pivot-warn">This points to a private or reserved address (<code>${esc(hit.host)}</code>). Public tools have no data on it, so check your own logs and asset inventory instead.</p>`;
  if (hit.why === "local") return `<p class="pivot-warn">This points to a file or share on a computer or network, not a public website. Don't put it into public tools. For a file, look up its hash instead.</p>`;
  return `<p class="pivot-warn"><code>.${esc(hit.ending)}</code> isn't a public domain ending, so this is an internal name, or not a web address at all (a file name, for example). Public tools have no data on it, and searching for it would put it in their logs. Check your own DNS, logs and asset inventory instead; for a file, look up its hash. <span class="pivot-note">(List of public domain endings updated ${esc(listDate())}.)</span></p>`;
}

function pivotGroups(hit) {
  let html = "";
  if (hit.type === "internal") {
    html += notPublicNote(hit);
  } else if (hit.type === "wrapped") {
    html += wrappedNote(hit);
  } else if (isPrivateIP(hit)) {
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
  } else if (hit.type === "asn") {
    html += pivotGroup("Look up this network (ASN)", hit.type, hit.value);
  } else if (hit.type === "attack") {
    html += pivotGroup("Look up this ATT&CK ID", hit.type, hit.value);
  }
  return html;
}

let pivotCurrent = null;
let bulkCurrent = null;
let lastPivotType = null;
function renderPivot() {
  const raw = pivotInput.value;
  const out = document.getElementById("pivot-out");
  document.getElementById("lookup").classList.toggle("has-value", !!raw);
  pivotCurrent = null;
  bulkCurrent = null;
  if (!raw.trim()) { out.innerHTML = ""; lastPivotType = null; return; }
  if (!ready) { out.innerHTML = `<div class="pivot-detect"><span>Loading tools…</span></div>`; return; }

  bulkCurrent = null;
  const bulk = splitIndicators(raw);
  // Several indicators, or one plus something that looked like an indicator but wasn't: list them.
  if (bulk.hits.length > 1 || (bulk.tokens > 1 && bulk.hits.length && (bulk.unknown.length || bulk.more))) return renderBulk(out, bulk);

  // One indicator: the whole input, or the only one found in a sentence or log line
  // ("IP: 8.8.8.8", "src=10.0.0.5:51234"), straight to its buttons.
  const clean = refang(raw);
  const fromText = bulk.tokens > 1;
  const hit = fromText ? bulk.hits[0] : (detect(clean) || bulk.hits[0]);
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
    <span class="pivot-type${NO_BUTTONS.has(hit.type) ? " bad" : ""}">${esc(labelFor(hit))}</span>
    <span class="pivot-value">${esc(hit.value)}</span>
    ${viaNote(hit)}
    ${fromText ? `<span class="pivot-refanged">found in your text</span>`
      : wasFanged && !hit.via ? `<span class="pivot-refanged">re-fanged from your input</span>` : ""}
    ${hit.port ? `<span class="pivot-refanged">port ${esc(hit.port)} left out</span>` : ""}
    <button class="btn small" type="button" id="pivot-copy">Copy</button>
    ${["ipv4","ipv6","domain","url","email"].includes(hit.kind || hit.type) ? `<button class="btn small" type="button" id="pivot-copy-defanged">Copy defanged</button>` : ""}
  </div>`;
  passiveHidden = 0;
  html += pivotGroups(hit);
  html += passiveNote();
  out.innerHTML = html;
}

// Several indicators pasted at once: one row per indicator, each opening to its lookup buttons.
function renderBulk(out, bulk) {
  out.classList.toggle("anim", lastPivotType !== "bulk");
  lastPivotType = "bulk";
  bulkCurrent = bulk.hits;
  const counts = {};
  for (const h of bulk.hits) counts[labelFor(h)] = (counts[labelFor(h)] || 0) + 1;
  const n = bulk.hits.length;
  let html = `<div class="pivot-detect">
    <span class="pivot-type">${n} indicator${n === 1 ? "" : "s"}</span>
    <span>${Object.entries(counts).map(([k, v]) => `${v} × ${esc(k)}`).join(" · ")}</span>
    <button class="btn small" type="button" id="bulk-copy">Copy all</button>
    <button class="btn small" type="button" id="bulk-copy-defanged">Copy all defanged</button>
    <button class="btn small" type="button" id="bulk-copy-table" title="A Markdown table (type, defanged indicator, note) for a ticket">Copy as table</button>
  </div>`;
  if (bulk.more) html += `<p class="pivot-warn">Showing the first ${n}. ${bulk.more} more were left out; look them up in smaller batches.</p>`;
  if (bulk.unknown.length) html += `<p class="pivot-warn">Not recognised, so skipped: <code>${bulk.unknown.slice(0, 10).map(esc).join("</code>, <code>")}</code>${bulk.unknown.length > 10 ? ` and ${bulk.unknown.length - 10} more` : ""}.</p>`;
  passiveHidden = 0;
  const rows = `<div class="bulk-list">` + bulk.hits.map(h => {
    const body = pivotGroups(h);
    const count = countLinks(body);
    const status = h.type === "internal" ? "not public, no lookups"
      : h.type === "wrapped" ? (count ? `protected link, ${count} lookup${count === 1 ? "" : "s"} for its domain` : "protected link, no lookups")
      : isPrivateIP(h) ? "private address" : `${count} lookup${count === 1 ? "" : "s"}${h.via ? " (unwrapped)" : ""}`;
    return `<details class="bulk-item">
      <summary><span class="pivot-type${NO_BUTTONS.has(h.type) ? " bad" : ""}">${esc(labelFor(h))}</span><span class="pivot-value">${esc(h.value)}</span><span class="bulk-count">${status}</span></summary>
      <div class="bulk-body">${body}</div>
    </details>`;
  }).join("") + `</div>`;
  html += passiveNote() + rows;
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
pivotInput.addEventListener("paste", e => {
  const text = e.clipboardData && e.clipboardData.getData("text");
  if (!text || !/[\r\n]/.test(text.trim())) return;
  e.preventDefault();
  const joined = text.trim().split(/\s*[\r\n]+\s*/).join(", ");
  pivotInput.setRangeText(joined, pivotInput.selectionStart, pivotInput.selectionEnd, "end");
  renderPivot();
});
pivotInput.addEventListener("keydown", e => { if (e.key === "Escape") { pivotInput.value = ""; renderPivot(); } });
document.getElementById("pivot-clear").addEventListener("click", () => { pivotInput.value = ""; renderPivot(); pivotInput.focus(); });
document.getElementById("pivot-out").addEventListener("click", e => {
  if (e.target.id === "pivot-show-all") { setFilter("all"); return; }
  if (bulkCurrent && e.target.id === "bulk-copy") { copyText(bulkCurrent.map(h => h.value).join("\n")).then(() => showToast(`Copied ${bulkCurrent.length}`)); return; }
  if (bulkCurrent && e.target.id === "bulk-copy-table") { copyText(markdownTable(bulkCurrent)).then(() => showToast(`Copied a table of ${bulkCurrent.length}`)); return; }
  if (bulkCurrent && e.target.id === "bulk-copy-defanged") { copyText(bulkCurrent.map(defangHit).join("\n")).then(() => showToast(`Copied ${bulkCurrent.length} defanged`)); return; }
  if (!pivotCurrent) return;
  if (e.target.id === "pivot-copy") copyText(pivotCurrent.value).then(() => showToast("Copied"));
  else if (e.target.id === "pivot-copy-defanged") copyText(defangHit(pivotCurrent)).then(() => showToast("Copied defanged"));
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
    if (e.key === "ArrowDown" || e.key === "Enter") { const link = document.querySelector("#pivot-out .pivot-link, #pivot-out summary"); if (link) { e.preventDefault(); link.focus(); } }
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
  applyHashView();   // a link such as …/#cat=malware opens on that view
  if (pivotInput.value) renderPivot();
}

// Load the weekly link-check results after the tools are showing; if it's missing, cards just don't show the line.
async function loadLinkStatus() {
  try {
    const res = await fetch("link-status.json", { cache: "no-cache" });
    if (!res.ok) return;
    const data = await res.json();
    if (data && typeof data.checked === "string" && data.tools && typeof data.tools === "object") {
      LINK_STATUS = data;
      render();
    }
  } catch(e) {}
}
start().then(loadLinkStatus);
