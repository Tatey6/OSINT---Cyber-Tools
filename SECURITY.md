# Security policy

SpotLight is a static site on GitHub Pages: plain HTML, CSS and JavaScript, with no backend, accounts or analytics. Favourites and notes stay in your own browser. A few GitHub Actions robots check the list and handle tool suggestions.

## Reporting a vulnerability

Please report security problems privately, not in a public issue:

**[Report a vulnerability](https://github.com/Tatey6/OSINT---Cyber-Tools/security/advisories/new)** (the repo's **Security** tab → **Report a vulnerability**). Only the repo's maintainers can see the report, and replies come through it.

Say what you found, how to reproduce it, and what an attacker could do with it. This is a personal, volunteer project, so reports are handled as soon as practical.

## In scope

- **The site's code** (`index.html`, `app.js`, `lookup.js`, `tlds.js`, `theme.js`, `styles.css`): for example script injection, a way around the Content Security Policy, or anything that makes the page contact another site by itself.
- **The lookup box sending something it shouldn't:** an internal name, private address, file name or a protection wrapper (Safe Links, Proofpoint) getting lookup buttons, or a lookup link that submits or scans instead of searching existing data.
- **The robots** in `.github/workflows/` and `.github/scripts/`, especially the suggestion robot, which reads text anyone can type into the **Suggest a tool** form: for example a way to run commands, change files or get the workflow's token.
- **A listed tool that has become unsafe:** its domain changed hands, it now serves malware or phishing, or it now collects more than its OPSEC note says.

## Out of scope

- **Vulnerabilities in the listed tools themselves.** Report those to the tool's operator.
- **A tool that now needs an account or payment, or whose link or lookup broke.** These aren't security problems, and the robots check every link weekly and every lookup monthly.
- **What you type into a listed tool is seen by that tool.** That's how they work, and the site says so: nothing entered into these tools is private.
- **Known and accepted:** other sites can show SpotLight inside a frame, because GitHub Pages can't send the `frame-ancestors` header. The site has no logins and sends no data, so the risk is low.

## Supported versions

Only the live site, built from the `main` branch.
