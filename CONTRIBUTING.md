# Adding or editing tools

## The easy way: the suggestion form

1. Open the **[Suggest a tool](https://github.com/Tatey6/OSINT---Cyber-Tools/issues/new?template=suggest-tool.yml)** form (also linked in the site's footer) and fill it in.
2. Within a minute, a comment appears on the issue with a preview of the tool card, the result of a link check, and anything that needs fixing. To fix something, edit the issue (**⋯ → Edit** on the first post) and the comment updates.
3. **Reviewer:** when the preview looks right, add the **approved** label. A pull request is opened that adds the tool to `tools.json`.
4. **Reviewer:** open the pull request and click **Merge pull request**. The tool is live a minute or two later, and the issue closes itself.

**To change a suggestion after approving it,** edit the issue, then remove the **approved** label and add it again. The pull request updates to match.

**To turn a suggestion down,** close the issue with a short comment explaining why.

Things the check catches: a missing category, a dead link, a tool that's already listed (even with a different `www` or `http`), an `http://` link, a badly written lookup line, and a missing OPSEC note on a risky tool. It also flags things worth a human look, such as a link that redirects somewhere else or a site that already has a tool listed.

The robot only adds what's in the form, and only after the **approved** label is added. Only people with write access to the repo can add labels.

## Finding new tools

Every Monday morning (9am Perth), the **Find new tools** robot checks the lists named in `.github/discovery-sources.json` for links added in the past week. It skips GitHub projects, social media and app stores, and anything already in `tools.json` or already suggested. Then it opens one **Possible new tools** issue:

- **Most likely useful:** up to 25 links whose descriptions mention cyber topics such as IPs, domains, malware, CVEs, phishing or breaches.
- **Other new links:** everything else, collapsed. Mostly general OSINT (people search, social media, maps).

For anything worth adding, click **Suggest it**. The suggestion form opens with the name, link and description filled in. Pick the category and OPSEC rating, check the description reads well, and submit. From there it's the normal suggestion process above.

Last week's issue closes when the new one opens. If nothing new turned up, no issue is opened.

**To run it now,** go to **Actions → Find new tools → Run workflow**. You can set how many days back to look (up to 90).

**To change which lists are watched,** edit `.github/discovery-sources.json`. Each line names a GitHub repository and the file in it that holds the list. A list that can't be read is named at the bottom of the issue.

The robot only reads public lists and writes an issue. It never changes `tools.json`.

## Looking after the site

These robots open an issue or pull request when something needs you. Otherwise they stay quiet.

**Problem report ("Problem: <tool>").** Someone used the flag icon on a tool's card. Check the report in a private window, signed out, then fix the tool's entry in `tools.json` (new address, removed lookup, corrected rating or description) or remove the tool if it now needs an account or payment. Close the issue with a short note. Reports of a tool that looks malicious or has changed hands should come privately (Security tab), not as a public issue.

**Quarterly review issue (1 Feb, May, Aug, Nov).** Lists the tools due for an OPSEC review: no `reviewed` date, or one 90 or more days old. Each has a checkbox, its OPSEC note and sample lookup links; ⚠ marks a rating that a simple word check thinks may be wrong. Check each tool in a private window, signed out, and tick it. Then set `reviewed` to that day for the ticked tools (one pull request), fix or remove anything that failed, and close the issue. If an issue is still open when the next quarter starts, the robot comments instead of overwriting your ticks. **Actions → Quarterly review → Run workflow** (tick **Dry run**) shows the current list any time.

**Link check issue (Mondays).** A tool's home page is broken or has moved. Open the link to confirm. If the tool has moved, update its `url` in `tools.json`. If it's gone for good, remove the tool. The issue closes itself on the next run once everything passes. "Couldn't verify" entries are sites that block robots and can usually be ignored.

**Lookup check issue (1st of the month).** A lookup button's search address has broken or changed. Each row has a sample link: click it and see whether the results page still shows the indicator. If the service changed its search address, find the new format (search for something on the site and copy the address bar), then update that lookup in `tools.json`, replacing the sample indicator with `{value}` or `{enc}`. If the service no longer offers that search, delete the lookup. The robot opens each sample page in a headless browser and reads it, so it also flags pages that say "No valid query" or ask you to sign in instead of showing the indicator. The issue's **Worth a look** list (pages that never showed the sample, home pages with a login form) doesn't open the issue by itself: check those signed out at the next review. To re-check by hand, **Actions → Lookup check → Run workflow**; tick **Dry run** to only see the report.

**Dependabot pull request (monthly, only when needed).** The workflows use shared building blocks from GitHub, such as `actions/checkout`. When one has a new version, Dependabot opens a pull request titled "Update workflow actions". Merge it. If a workflow fails afterwards, revert the pull request from its page and tell whoever maintains the repo.

**README numbers.** These update themselves whenever `tools.json` changes. Don't edit the numbers by hand: they sit between hidden `<!-- ... -->` markers and are overwritten. Everything else in the README is yours to edit.

**Running anything now.** Every robot except the suggestion one has a **Run workflow** button under **Actions**.

## Editing tools.json by hand

Every tool on the site comes from one file: **`tools.json`**. Edit it on GitHub (open the file, click the pencil), commit, and the site updates about a minute later.

A check runs automatically on every change. If you see a red ✗ next to your commit, open it to see a plain-English list of what to fix. The live site skips any broken entry rather than going blank, but fix it promptly so the tool shows up.

## A tool entry

Copy an existing entry, paste it after another one (mind the commas), and change the values.

```json
{
  "id": "example-tool",
  "name": "Example Tool",
  "url": "https://example.com",
  "desc": "One sentence on what the tool does and when to use it.",
  "cats": ["intel", "network"],
  "tags": ["intel", "network"],
  "opsec": "passive",
  "opsecNote": "Anything specific to watch for, or \"\" if nothing.",
  "lookups": {
    "ip": "https://example.com/ip/{value}"
  }
}
```

| Field | What it is | Rules |
|---|---|---|
| `id` | A permanent name used to store people's favourites and notes | Lowercase letters, numbers and dashes. **Never change it once published**, or people lose their notes for that tool. |
| `name` | The name shown on the card | Can be changed any time. |
| `url` | The tool's home page | Must start with `https://`. |
| `desc` | One sentence for the card | Under about 300 characters. |
| `cats` | Which sidebar categories it appears under | At least one. Must match a category `id` exactly, all lowercase. |
| `tags` | The small labels on the card, also searchable | Category ids, or ids from `extraTags` (such as `sandbox`). If a tag is a category id, put it in `cats` too. |
| `opsec` | The OPSEC rating | `public`, `active`, `passive` or `reference` (see below). |
| `opsecNote` | One sentence of OPSEC detail | Required in practice for `public` and `active`. Use `""` for none. |
| `lookups` | *Optional.* Adds the tool to the indicator lookup | See below. |
| `lookupLabel` | *Optional.* A shorter name for the lookup button | e.g. `"Cisco Talos"` instead of the full name. |
| `added` | *Optional.* Date added, as `"2026-10-21"` | Filled in automatically by the suggestion pipeline. |
| `reviewed` | *Optional.* Date someone last checked the tool signed out, as `"2026-11-24"` | Still free without signing up, still does what the description says, rating and note still right, lookups still work. Set to the approval date by the suggestion pipeline. The **Quarterly review** robot lists tools with no date or one 90+ days old. Never in the future. |

### OPSEC ratings

| Rating | Use when |
|---|---|
| `public` | Others can see what you submit (public scans, uploaded samples). |
| `active` | The tool connects to the target site or IP, so the target sees traffic. |
| `passive` | It only searches data the tool already holds. |
| `reference` | No indicator is entered: documentation, databases, roadmaps. |

When unsure, pick the more cautious rating.

### Lookups

Lookup types are `ip`, `domain`, `url`, `hash`, `email`, `cve`, `asn` (an autonomous system number such as `AS15169`) and `attack` (a MITRE ATT&CK technique, sub-technique, group or software ID such as `T1059.001`, `G0007` or `S0002`). Each one is a URL with a placeholder where the indicator goes:

| Placeholder | Becomes |
|---|---|
| `{value}` | The indicator as-is, e.g. `8.8.8.8` |
| `{enc}` | The indicator made safe for a URL. Use this for URLs, emails and anything after `?` or `#`. |
| `{enc2}` | Encoded twice (only VirusTotal's URL search needs this) |
| `{hashtype}` | `md5`, `sha1` or `sha256` |
| `{cveyear}` / `{cvenum}` | For `CVE-2024-3400`: `2024` / `2024-3400` |
| `{asnum}` | For `AS15169`: `15169` (`{value}` gives `AS15169`) |
| `{attackpath}` | Where the ID lives on attack.mitre.org: `techniques/T1059/001`, `groups/G0007` or `software/S0002` |

To limit a hash lookup to one hash type, or give the button its own label:

```json
"hash": { "url": "https://example.com/file?s={value}", "only": ["sha256"] },
"email": { "url": "https://example.com/", "label": "Example (paste it in)" }
```

**Finding a lookup link for a tool (about a minute):**

1. On the tool's site, search for a harmless test value: `8.8.8.8` (IP), `google.com` (domain) or `test@example.com` (email).
2. When the results appear, look at the address bar. If the test value is in the address (such as `…/ip/8.8.8.8` or `…?q=google.com`), copy it. If the address didn't change, the site doesn't support lookup links, so leave it out.
3. Check it: swap the value in the address for another one (`1.1.1.1` or `example.com`) and press Enter. If the results change, it works.
4. Replace the test value with `{value}`, or `{enc}` if it comes after a `?` or `#`, for example `ip: https://example.com/ip/{value}`.

**Only add passive lookups.** A lookup link must search data the tool already has. Never add a link that makes a service scan, visit or publish the indicator.

Lookup buttons appear in the order listed in `lookupOrder` at the top of the file. Tools not listed there appear after, in file order.

## Adding a category

Add it to the `categories` list at the top of `tools.json`:

```json
{ "id": "cloud", "label": "Cloud" }
```

The sidebar button appears automatically. Then add `"cloud"` to the `cats` of the tools that belong in it.

New categories created through the suggestion form are added for you. A category you add by hand appears in the form's dropdown after the next approved suggestion. To add it straight away, also add its label between the `CATEGORIES-START` and `CATEGORIES-END` lines in `.github/ISSUE_TEMPLATE/suggest-tool.yml`.

## Checking your changes before committing

If you have Node.js installed, run this in the repo folder:

```
node .github/scripts/validate-tools.mjs
```

If you changed `lookup.js` (the lookup box's code), also run its tests. Known gaps are listed as TODO and don't count as failures:

```
node --test ".github/tests/*.test.mjs"
```

If you changed `app.js`, `lookup.js`, `tlds.js`, `styles.css`, `theme.js` or `fonts/fonts.css`, set one new 8-digit `?v=` number on all 6 versioned links (4 in `index.html`, the `lookup.js` import at the top of `app.js`, the `tlds.js` import at the top of `lookup.js`), so browsers don't mix old and new files. Validate checks this on every pull request. To check it yourself:

```
node .github/scripts/check-version.mjs
```

To preview the site on your own computer, run `python3 -m http.server` in the repo folder and open `http://localhost:8000`. Opening `index.html` by double-clicking it won't load the tools, because browsers block pages opened from disk from reading other files.
