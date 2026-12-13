# Security and privacy

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/CZL-Homelab/WallLoop/security/advisories/new). Keep potential vulnerabilities out of public issues and pull requests. Reports in English or Chinese are welcome.

Include the affected version or commit, browser version, expected behavior, observed impact and the smallest steps to reproduce using synthetic data. Never send working credentials, exported sessions, live dashboards or unredacted logs. Coordinate public disclosure with the maintainers in the private report.

For accidental credential exposure, revoke or rotate the credential first. Removing a file in a later commit leaves earlier versions accessible. Share only the location of the exposure privately so the maintainers can coordinate cleanup.

## Supported versions

WallLoop is in early development. Security fixes target the current version on `main`. If you loaded an older checkout, update it, reload the extension and check whether the issue still occurs. There are no separate maintenance branches.

## Data on your computer

- The extension stores the saved playlist, language and startup preference in `chrome.storage.local`. This includes full URLs, titles and selectors in plain text. Playback state uses `chrome.storage.session`. Treat anyone with access to the browser profile as having access to this information.
- No WallLoop backend, analytics, remote configuration or remote code is used. Each dashboard is a normal top-level browser tab. Sites receive normal browser requests, can load third-party content and may appear in browser history, synced tabs, downloads or session restoration. Use a dedicated profile and a read-only dashboard account for a shared display.
- The extension asks for optional HTTP(S) site access when picking positions, playing, or saving an auto-start playlist. The browser controls grants. Removing a URL from a playlist does not revoke a previous grant. Review site access from the extension's details in the browser.
- Clicking the WallLoop toolbar icon gives the extension temporary access to the current tab through `activeTab`. WallLoop uses this access to display the floating controls in the main frame. The controls receive playback progress and the current page's URL and capture details for inspection and export. Other pages' playlist entries stay out of the panel.
- **Add this page** transfers the current title and URL from the active tab to the editor draft using session storage. Saving the playlist stores this information with the rest of the configuration.
- Capturing from the floating controls stores the current page and scroll measurements locally. Exporting positions includes this page's full URL. **Read tabs in this window** asks for browser tab access and imports the titles and HTTP(S) addresses in the editor's window.
- Preview and playback can reuse matching tabs in the current window. WallLoop runs its positioning function in the main frame after checking the origin. During playback it also checks the path before positioning or reloading a dashboard. The function measures the layout, resolves CSS selectors and reads or sets scroll positions. It does not read cookies, form values or dashboard text.
- The browser prompts for site permissions. Confirm the sites match your intent. Opening a playlist can visit URLs with your existing signed-in session. Review every imported URL and redirect before playing, even on an already authorized site.
- Import resets the draft startup switch to off. Importing alone leaves the previously saved settings in place. Save explicitly to replace them. Disable startup and save before retiring a display. Remove the extension to clear its stored configuration and grants. Separately remove any exports and browser history as needed.

## Public repository hygiene

An exported JSON file is a **private backup**. Never paste it into an issue, pull request or chat. Even a URL without a password can contain signed paths, tenant IDs, query variables and session data. Validation rejects userinfo and some common sensitive query names, but cannot recognize all secrets.

This repository uses GitHub secret scanning and push protection. The local `npm run check:public` command checks staged files for common private data patterns. Review all content manually too, especially screenshots and commit author details.
