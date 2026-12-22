# SpotLight · Free Cyber Tools Index

A searchable index of free, web-based cybersecurity tools, with a built-in indicator lookup, OPSEC ratings on every tool, and automatic checks that every link and lookup still works. No install and no account needed: open it in a browser and go.

**Live site:** [https://tatey6.github.io/OSINT---Cyber-Tools/](https://tatey6.github.io/OSINT---Cyber-Tools/)

> ⚠️ **Nothing you enter into these tools is private.** They're third-party services, and several publish what you submit. Never enter client data, internal hostnames, credentials or sensitive files. Look up a file's hash instead of uploading the file.

---

## What's included

**<!-- TOOL-COUNT -->95<!-- /TOOL-COUNT --> tools**, each verified to work without a paid account. Most tools sit in more than one category.

<!-- CATEGORY-TABLE -->
| Category | Tools | Examples |
|---|---|---|
| URL / file scan | 18 | VirusTotal, URLScan.io, Metadefender, URLhaus |
| Threat intel | 30 | AbuseIPDB, Cisco Talos Intelligence, OTX – AlienVault, GreyNoise |
| OSINT | 16 | OSINT Framework, GrayhatWarfare, Wayback Machine, Intelligence X |
| Malware | 16 | ANY.RUN, Hybrid Analysis, MalwareBazaar, Joe Sandbox |
| Network / IoT | 19 | TorMap, Shodan, Censys, FullHunt |
| Vulnerabilities | 8 | NVD – NIST, Exploit-DB, CVE Details, CIRCL CVE Search |
| Breach / creds | 9 | WhiteIntel, Breach House, Have I Been Pwned, Pwned Passwords |
| Domain / DNS | 25 | MXToolbox, DNSDumpster, WHOIS Lookup, DomainTools WHOIS |
| Email | 10 | SpoofCheck, Microsoft Message Header Analyzer, The Network Tools, Sendfinery |
<!-- /CATEGORY-TABLE -->

---

## Features

### Indicator lookup
Paste an IP, domain, URL, file hash (MD5, SHA-1 or SHA-256), email address, CVE ID, ASN (`AS15169`) or MITRE ATT&CK ID (technique `T1059.001`, group `G0007` or software `S0002`). The page detects what it is and shows one-click lookups in every relevant tool.

- **Defanged input works.** `hxxps://evil[.]com`, `hxxps[:]//evil[.]com` and `bob[@]phish[.]co` are re-fanged automatically. Brackets, quotes and a full stop around a value are dropped, and `1.2.3.4:8080` or `evil.com:443` looks up the host (the port is noted).
- **Safe Links and Proofpoint links are unwrapped.** Paste a Microsoft Safe Links (email or Teams), Google redirect or Proofpoint URL Defense link and the lookups go to the real link inside, decoded in your browser. The wrapped link itself is never looked up: it can identify the person the email was sent to. Mimecast links keep the real link on Mimecast's servers, so they get a note instead (plus the destination domain's lookups when the link shows it).
- **It pivots a step further.** A URL also gives lookups for its domain, and an email also gives lookups for the sender's domain.
- **Copy** and **Copy defanged** buttons give you a clean or ticket-safe version of the indicator.
- **Private addresses and internal names are caught.** IPs like `10.x.x.x`, `192.168.x.x` or `fe80::1`, names like `dc01.corp.local` or `printer.lan`, file names like `invoice.pdf`, and links to any of these get a note to check your own logs instead, and no lookup buttons. Public tools have no data on them, and searching would put them in those tools' logs. A name counts as public only if it ends in a real domain ending from IANA's list.
- **Lookups are passive only.** Every button searches data the tool already holds. None of them tell a service to scan or visit the indicator.
- **Every button shows its tool's OPSEC rating** as a coloured dot (the same colours as the cards); hover for the rating and the tool's note.

### Bulk lookup
Paste a list of indicators, one per line or separated by commas or spaces, or a few lines of text straight from a ticket or log. You get a count by type, **Copy all** and **Copy all defanged** buttons, and one row per indicator that opens to its lookup buttons. Log fields like `src=10.0.0.5` are read as their value. **Copy as table** gives a Markdown table (type, defanged indicator, note) to paste into a ticket. Duplicates are dropped, plain words are skipped quietly, anything that looks like an indicator but isn't recognised (such as `1.2.3`) is listed as skipped, and up to 50 are handled at once. If the text holds just one indicator, its buttons show straight away. Nothing is opened or sent until you click a button.

### OPSEC ratings
Every tool card shows how the tool handles what you give it, with a short note on anything specific to watch for, such as which setting keeps a scan private.

<!-- OPSEC-TABLE -->
| Rating | Meaning | Tools |
|---|---|---|
| 🔴 **Submissions public** | Others can see what you submit | 17 |
| 🟠 **Contacts target** | The tool connects to the site or IP, so the target sees traffic | 15 |
| 🟢 **Passive lookup** | Searches existing data only | 46 |
| ⚪ **Reference** | No indicator needed | 17 |
<!-- /OPSEC-TABLE -->

The **Passive only** filter shows just the passive and reference tools, which is a safe default view for newer analysts. It applies to the indicator lookup too: buttons for tools rated Submissions public or Contacts target are hidden, with a note saying how many and a **Show all tools** link.

### Link status
Each card shows the result of the latest weekly link check, such as **✓ Link OK · 30 Nov**, **Can't auto-check** (the site blocks automated checks) or a warning if the link has broken or moved. Hover over it for details.

### Favourites, notes and recently used
- **Favourites:** star any tool and it sorts to the top, and its lookup buttons come first (marked ★). The **Favourites** filter shows only starred tools.
- **Links to a view:** picking a category or view puts it in the address (e.g. `…/#cat=malware`, `…/#cat=passive`), so you can bookmark it or send it to a new analyst. Only the filter goes in the address, never an indicator or a search.
- **By lookup type:** show only the tools that have a lookup button for an IP, domain, URL, hash, email or CVE.
- **Report a problem:** the flag icon on a tool's card opens a GitHub issue form with the tool filled in, for a broken link, a tool that now needs an account, a lookup that doesn't work or a rating that looks wrong.
- **Notes:** add your own notes to any tool, such as what it's best for or its limits. Notes show on the card, are searchable, and have their own **Has notes** filter.
- **Recently used:** your last 8 tools appear above the grid, including ones opened from the indicator lookup.
- **Backup:** open **Your data** in the top bar. **Export** downloads a small `.json` file, and **Import** merges it back in on another browser or device. Backups from older versions still import.

All of this is stored in your own browser only. Nothing is sent anywhere, and nobody else can see your favourites, notes or history.

### Search, filter, copy and open
- Search matches tool names, domains, descriptions, tags and your own notes.
- The sidebar filters by category or by your own views (Favourites, Has notes, Passive only), with a count on each. On phones it becomes swipeable rows.
- Every card shows the tool's domain and has buttons to add a note, copy the URL, open the tool in a new tab, or star it. On desktop the buttons appear on hover.
- Switch between **Grid** and a denser **List** view. Your choice is remembered.

### Light and dark themes
The site follows your device's light or dark setting. The moon button in the top bar overrides it, and your choice is remembered.

### Keyboard shortcuts
Press `?` on the site to see these at any time.

| Key | Action |
|---|---|
| `/` | Search tools |
| `i` | Look up an indicator |
| `a` / `f` / `p` | Show all / favourites / passive only |
| `v` | Switch between grid and list view |
| `↓` or `Enter` | From a search or lookup box, jump to the results |
| `Esc` | Clear and leave a box |
| Arrow keys, `j` / `k` | Move between tool cards |
| `Enter` or `o` | Open the selected tool |
| `s` | Star or unstar the selected tool |
| `n` | Add or edit a note on the selected tool |
| `c` | Copy the selected tool's URL |
| `Ctrl` + `Enter` | Save a note |

Shortcuts never fire while you're typing, and they don't override browser shortcuts like `Ctrl` + `F`.

---

## Suggesting and adding tools

**Know a free tool that should be here?** [Suggest a tool](https://github.com/Tatey6/OSINT---Cyber-Tools/issues/new?template=suggest-tool.yml) using the short form (a free GitHub account is needed). A check replies within a minute with a preview and anything that needs fixing. Once the tool is approved, it's added to the site automatically. Blank issues are turned off, so every suggestion goes through the form and its checks.

The tool list lives in **`tools.json`**, separate from the page code. It can also be edited by hand. See **[CONTRIBUTING.md](CONTRIBUTING.md)** for the format, the rules and how suggestions are reviewed.

**New tools are found automatically, too.** Every Monday a robot checks a handful of well-maintained "awesome" lists for links added that week, drops anything already listed or already suggested, ranks the rest by how cyber-related they look, and opens a **Possible new tools** issue. Each tool in it has a **Suggest it** link that opens the form already filled in. Nothing is added without going through the form and a review.

Every change to `tools.json` is checked automatically. Mistakes such as an uppercase category, a missing comma, a duplicate tool or an `http://` link are caught, with a plain-English explanation of what to fix.

---

## Repo structure

```
index.html                              The page layout and its security policy
styles.css                              The styles
app.js                                  The site's code
lookup.js                               Indicator detection and lookup links, shared with the lookup tester
tlds.js                                 The list of public domain endings (from IANA), used to spot internal names; refreshed monthly by a robot
theme.js                                Applies your light or dark theme before the page draws
fonts/                                  Self-hosted fonts (Archivo, JetBrains Mono) and their SIL Open Font Licences
tools.json                              The tool list, categories and lookup links
link-status.json                        The latest weekly link-check results, written by the link checker
CONTRIBUTING.md                         How to add or edit tools
LICENSE                                 MIT licence
README.md                               This file
.github/ISSUE_TEMPLATE/suggest-tool.yml The "Suggest a tool" form
.github/ISSUE_TEMPLATE/config.yml       Turns off blank issues, so suggestions use the form
.github/discovery-sources.json          The lists the weekly tool finder watches
.github/workflows/validate.yml          Checks tools.json and tests the lookup code on every change
.github/workflows/link-check.yml        Weekly link-check schedule
.github/workflows/suggestions.yml       Checks suggestions and opens pull requests
.github/workflows/discover-tools.yml    Weekly "Possible new tools" issue
.github/workflows/lookup-check.yml      Monthly test of every lookup button, reading each page in headless Chrome
.github/workflows/update-readme.yml     Keeps the numbers in this README up to date
.github/workflows/update-tlds.yml       Monthly refresh of tlds.js from IANA's list (opens a pull request)
.github/workflows/review-reminder.yml   Quarterly list of tools due for an OPSEC review
.github/dependabot.yml                  Monthly updates for the workflows' building blocks
.github/scripts/validate-tools.mjs      The tools.json checker
.github/scripts/check-links.mjs         The link checker
.github/scripts/suggestion.mjs          Turns a suggestion into a tools.json entry
.github/scripts/discover-tools.mjs      Finds new links in the watched lists
.github/scripts/check-lookups.mjs       The lookup button tester
.github/scripts/update-readme.mjs       Recounts tools for this README
.github/scripts/update-tlds.mjs         Compares tlds.js with IANA's list and adds new endings
.github/scripts/review-reminder.mjs     Works out which tools are due for review
.github/tests/lookup.test.mjs           Tests for lookup.js (Node's built-in test runner, no dependencies)
.github/tests/update-tlds.test.mjs      Tests for the domain-endings refresh
```

### What runs automatically

| When | What | What you see |
|---|---|---|
| Any change to `tools.json` | Checks it for mistakes, then updates the numbers in this README | A green ✓ or red ✗ on the commit |
| Any pull request | Checks `tools.json` and runs the tests for the lookup code | A green ✓ or red ✗ on the pull request |
| A suggestion is opened or edited | Checks it and previews the tool card | A comment on the issue |
| You add the **approved** label | Adds the tool to `tools.json` | A pull request to merge |
| Mondays, 8am Perth | Tests every tool's home page and saves the results for the site | The link status on each card, and a **Link check** issue if something's broken |
| Mondays, 9am Perth | Looks for new tools in curated lists | A **Possible new tools** issue |
| 1st of the month, 10am Perth | Tests every lookup button and reads each results page (and each home page) in a headless browser | A **Lookup check** issue, only if something's broken or changed |
| 1st of Feb, May, Aug and Nov | Lists the tools whose OPSEC review is due (never reviewed, or 90+ days ago), with sample lookups and possible mislabels | A **Quarterly review** issue to work through |
| 15th of the month, 10am Perth | Compares the list of public domain endings (`tlds.js`) with IANA's and adds any new ones | A pull request to merge, only if IANA has new endings |
| Monthly | Checks the workflows' building blocks for updates | A Dependabot pull request, only if there's an update |

No frameworks, no build step, no dependencies and no outside resources: the fonts are hosted here too, so opening the site doesn't contact any other server. A strict Content Security Policy only lets the page load its own files, and other sites aren't told you came from here. GitHub Pages serves the files directly and redeploys about a minute after each commit.

To preview locally, run `python3 -m http.server` in the repo folder and open `http://localhost:8000`. Opening `index.html` straight from disk won't load the tool list.

---

## Licence

Released under the [MIT Licence](LICENSE). © 2026 Tatey6. The fonts in `fonts/` are under the SIL Open Font Licence (see the `OFL-*.txt` files there).

Tool names and trademarks belong to their respective owners and are used here only to identify and link to their services.

## Disclaimer

All tools listed are third-party services and are not affiliated with this project. Free tiers, terms and privacy practices change. Check a tool's current terms before using it for work, and always follow your organisation's policies on handling client data.
