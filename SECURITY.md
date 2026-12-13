# Security and privacy

Please use [GitHub private vulnerability reporting](https://github.com/CZL-Homelab/WallLoop/security/advisories/new) if enabled. If unavailable, ask a maintainer for a private channel without posting sensitive details. Use reserved domains, artificial data and the smallest reproducer possible. Never send live credentials, session exports or dashboard snapshots.

## Data on your computer

- The extension stores the saved playlist, language and startup preference in `chrome.storage.local`. This includes full URLs, titles and selectors in plain text. Playback state uses `chrome.storage.session`. Treat anyone with access to the browser profile as having access to this information.
- No WallLoop backend, analytics, remote configuration or remote code is used. Each dashboard is a normal top-level browser tab. Sites receive normal browser requests, can load third-party content and may appear in browser history, synced tabs, downloads or session restoration. Use a dedicated profile and a read-only dashboard account for a shared display.
- The extension asks for optional HTTP(S) site access when picking positions, playing, or saving an auto-start playlist. The browser controls grants. Removing a URL from a playlist does not revoke a previous grant. Review site access from the extension's details in the browser.
- Clicking the WallLoop toolbar icon gives the extension temporary access to the current tab through `activeTab`. WallLoop uses this access to display the floating controls in the main frame. The controls receive playback progress and status without playlist URLs, names or selectors.
- **Add this page** transfers the current title and URL from the active tab to the editor draft using session storage. Saving the playlist stores this information with the rest of the configuration.
- Capturing from the floating controls stores the current page and scroll measurements locally. Exporting positions includes this page's full URL. **Read tabs in this window** asks for browser tab access and imports the titles and HTTP(S) addresses in the editor's window.
- WallLoop injects its positioning function into the main frame of its own preview and playback tabs after checking the configured origin. The function measures the layout, resolves CSS selectors and reads or sets scroll positions. It does not read cookies, form values or dashboard text.
- The browser prompts for site permissions. Confirm the sites match your intent. Opening a playlist can visit URLs with your existing signed-in session. Review every imported URL and redirect before playing, even on an already authorized site.
- Import resets the draft startup switch to off. Importing alone leaves the previously saved settings in place. Save explicitly to replace them. Disable startup and save before retiring a display. Remove the extension to clear its stored configuration and grants. Separately remove any exports and browser history as needed.

## Public repository hygiene

An exported JSON file is a **private backup**. Never paste it into an issue, pull request or chat. Even a URL without a password can contain signed paths, tenant IDs, query variables and session data. Validation rejects userinfo and some common sensitive query names, but cannot recognize all secrets.

If a credential is shared accidentally, revoke or rotate it immediately. Contact the repository maintainers privately to coordinate removal. Deleting a file in a later commit leaves earlier versions accessible.
