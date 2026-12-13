# WallLoop

[简体中文](docs/README.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [Security & privacy](SECURITY.md)

WallLoop turns long, live dashboards into a rotating display. It opens each URL in its own tab, scrolls to a position, holds it for the time you choose, then moves on. Charts keep running in the browser and use the current profile’s sign-in session.

![WallLoop's two-page playlist editor with a six-minute preview](docs/playlist.png)

## Start in Chrome

1. [Download the source ZIP](https://github.com/CZL-Homelab/WallLoop/archive/refs/heads/main.zip) and extract it to a folder you plan to keep. Alternatively, clone this repository.
2. Open `chrome://extensions` in Chrome 120 or later. Enable **Developer mode**, choose **Load unpacked**, and select the **`extension/`** folder containing `manifest.json`. No build tools are needed.
3. Sign in to your dashboards using the same browser profile. On a dashboard, click the WallLoop toolbar icon and choose **Add this page** to open the editor with its address and title filled in. **Full settings** opens your current playlist in a new tab.
4. Choose **Start** and approve access to the sites you recognize. WallLoop saves the playlist and plays it in your current Chrome window. It reuses matching tabs and opens tabs for missing pages. **Read tabs in this window** can fill the playlist from open web tabs after you grant access to their addresses and titles.

The editor starts with one blank page using automatic pagination. You can import the [two-dashboard example](examples/two-dashboards.json) and replace its placeholder URLs to try the following playlist.

| Page | Scroll positions | Hold per screen | Subtotal |
| --- | --- | ---: | ---: |
| A | 0%, 25%, 50%, 75%, 100% | 60 s | 5 min |
| B | 0%, 100% | 30 s | 1 min |

With looping enabled, B’s final screen returns to the top of A. For a quick test, set both dwell times to 3 seconds. The seven screens take about 21 seconds plus loading time.

## Adjust the display

| Mode | Behavior | When to use it |
| --- | --- | --- |
| Fixed count | Spaces the chosen number of stops evenly over the **scrollable distance**. One stop means the top. | You know how many screens you want. Tall pages can have gaps if you choose too few stops. |
| Automatic | Advances by the visible height minus any overlap. The last stop aligns with the bottom. | You want to cover the full page, even if its height changes. |
| Positions | Plays the views you capture from the live page. | You want to align panel headings or vary the dwell time for individual screens. |

Enter the page URL and choose **Pick positions visually**. In the preview window, scroll to the view you want and choose **Capture current view**. Leave the seconds field empty to use the page’s default, or enter a time for that view. Choose **Use these positions** to return to the editor. To add more views later, choose **Capture more views**. The picker opens at the last recorded position and keeps existing views by default. Back in the editor, reorder, remove or change the dwell time of individual views before saving or playing.

While already on a dashboard, use **Capture current position** in the floating controls to collect views without leaving the tab. Inspect the pixel offsets, percentages and scroll area under **Position details**. **Save positions** adds the captures to the playlist, and **Export positions** downloads a JSON file for that dashboard.

Captured positions use pixel offsets in the selected scroll area. Under **Edit positions manually** you can also use percentages and CSS selectors. The following settings hold the top for 10 seconds, use the page default at 800 pixels, then show the element matching `#services` for 45 seconds.

```text
0% @ 10
800px
#services @ 45
```

**Grafana and other dashboards.** Open a dashboard directly in the browser. If the outer page stays still, WallLoop looks for a large scrollable area inside the main frame. For an incorrect match, open **Advanced settings** and specify the CSS selector of the scrolling container. Use **Automatic** with some overlap if a fixed header cuts off panel titles. For panels that update themselves, leave whole-page reloading at 0.

**Timing and controls.** Drag the floating controls by their header to move them. Click the toolbar icon again or use the close button to hide them. On browser pages that block extensions from adding controls, the toolbar icon opens the editor directly. Each page can reload independently at intervals of at least 5 seconds. Pause suspends rotation and scheduled reloads. Resuming restarts the reload intervals. The browser may delay background work or suspend a sleeping display.

| Default shortcut | Action |
| --- | --- |
| `Alt + Shift + P` | Pause or resume |
| `Alt + Shift + ←` / `→` | Previous or next screen |
| `Alt + Shift + S` | Stop playback |

Check `chrome://extensions/shortcuts` for conflicts. Stopping or finishing a single pass closes tabs WallLoop opened for playback and keeps your original tabs. Closing or moving a playback tab yourself stops the session. The startup switch can start the saved playlist when Chrome opens.

## Test without a dashboard

With Node.js 22 or 24 installed, run `npm run demo` in the repository root. Use the two loopback URLs printed in the terminal. The first page has five document-height screens and the second has a two-screen nested scroll area. Press `Ctrl+C` to stop the demo server. See [the test guide](CONTRIBUTING.md) for automated checks.

## Privacy and limits

- Settings are stored locally. The extension has no backend, telemetry or runtime dependencies. Each dashboard still makes its normal network requests. Use a read-only account and a dedicated display profile.
- **Keep exported JSON private.** It contains full URLs, names and selectors. Avoid signed links or tokens. Imported lists open as drafts. Review every URL before starting. See [the data and permission guide](SECURITY.md).
- This first version supports one active playlist of up to 32 HTTP(S) pages per profile. Save separate playlists as private JSON backups. Multiple simultaneous windows, cross-frame scrolling and closed shadow roots are outside the current scope.
- Dynamic layouts, sign-in redirects and virtualized dashboards may need manual adjustment. If a page cannot be positioned after retries, check the editor for a message and resume after correcting the page or sign-in.

WallLoop is available under the [MIT License](LICENSE). Contributions and bug reports with synthetic examples are welcome.
