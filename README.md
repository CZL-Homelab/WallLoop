<h1 align="center"><img src="extension/icons/128.png" width="40" alt="" align="absmiddle"> WallLoop</h1>

<p align="center">
  <strong>Turn long dashboards into a live, screen-by-screen slideshow.</strong><br>
  Keep your Chrome session, save playlists locally and run without a server.
</p>

<p align="center">
  <a href="https://github.com/CZL-Homelab/WallLoop/actions/workflows/checks.yml"><img alt="Checks" src="https://github.com/CZL-Homelab/WallLoop/actions/workflows/checks.yml/badge.svg?branch=main"></a>
  <a href="extension/manifest.json"><img alt="Chrome 120+" src="https://img.shields.io/badge/Chrome-120%2B-6249D9?logo=googlechrome&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-10846E"></a>
</p>

<p align="center">
  <a href="https://github.com/CZL-Homelab/WallLoop/releases/latest"><strong>Download extension</strong></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="examples/two-dashboards.json">Example playlist</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="docs/README.zh-CN.md">简体中文</a>
</p>

![WallLoop playlist with two example dashboards, seven screens and a six-minute loop](docs/playlist.png)

## Quick start

1. Download the `WallLoop-v*.zip` asset from the [latest release](https://github.com/CZL-Homelab/WallLoop/releases/latest) and extract it somewhere permanent. No build tools are needed.
2. Open `chrome://extensions` in **Chrome 120+**. Enable **Developer mode**, choose **Load unpacked** and select the extracted folder containing `manifest.json`. For a source checkout, select its `extension/` subfolder.
3. Sign in to a dashboard. Click WallLoop on the toolbar and choose **Add this page** to copy its title and address into the draft. **Full settings** opens your playlist.
4. Click **Start** and approve the sites you recognize. WallLoop saves the playlist, reuses matching tabs in the current window and opens missing pages.

> [!TIP]
> The editor starts with one blank page in automatic mode. Use **Read tabs in this window** to add open pages or import the example below and replace its URLs. Set both example dwell times to **3 seconds** to try all seven screens in about 21 seconds.

<details>
<summary><strong>Try it without a Grafana account</strong></summary>

With Node.js 22 or 24, run `npm run demo` from the project root. Paste the two URLs printed in the terminal into WallLoop. The first fixture scrolls the document and the second scrolls inside a nested container. Press `Ctrl+C` in the terminal to stop the demo.

</details>

## How a loop works

WallLoop keeps the original tabs open so charts can update between stops. The [sample playlist](examples/two-dashboards.json) starts at the top of the first dashboard, visits seven positions, then returns to the beginning. Replace the example URLs before playing.

| Dashboard | Scroll positions | Per screen | Total |
| --- | --- | ---: | ---: |
| Infrastructure overview | 0% → 25% → 50% → 75% → 100% | 60 s | 5 min |
| Service health | 0% → 100% | 30 s | 1 min |

### Choose where to stop

| Mode | Best for | How it works |
| --- | --- | --- |
| **Automatic** | Covering every part of a changing dashboard | Moves one viewport at a time, minus optional overlap. The final screen aligns with the bottom. |
| **Fixed count** | Keeping a predictable loop length | Spreads stops evenly over the scrollable distance. Choose enough stops to avoid gaps. |
| **Positions** | Aligning panel headings and varying dwell times | Capture views directly or enter percentages, pixel offsets and CSS selectors. |

**From the dashboard.** Click the toolbar icon and drag the floating controls by their header. Scroll and choose **Capture current position** for each view. Inspect offsets, percentages and the scroll area under **Position details**. **Save positions** updates the playlist. **Export positions** downloads JSON for that dashboard.

**From the editor.** Enter a URL and choose **Pick positions visually**. Scroll in the preview tab and click **Capture current view**. Set an optional dwell time per view. Choose **Use these positions** to reorder, remove or retime views in the editor. **Capture more views** keeps earlier positions by default.

<details>
<summary><strong>Example with different dwell times on one page</strong></summary>

Choose **Positions → Edit positions manually** and enter the following three lines.

```text
0% @ 10
800px
#services @ 45
```

The top stays visible for 10 seconds. The next stop uses the page default at 800 pixels. The final stop holds the element matching `#services` for 45 seconds.

</details>

## Playback controls

<table>
<tr>
<td width="41%" align="center"><img src="docs/player.png" width="295" alt="Playing screen 3 of 5 with 59 seconds left"></td>
<td valign="middle">
<p>Return to the editor to see the countdown, switch screens or return to the active dashboard.</p>
<p><kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> &nbsp; Pause or resume</p>
<p><kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>←</kbd> &nbsp; Previous screen</p>
<p><kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>→</kbd> &nbsp; Next screen</p>
<p><kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> &nbsp; Stop playback</p>
</td>
</tr>
</table>

Change shortcuts at `chrome://extensions/shortcuts`. Pause suspends the countdown, automatic retries and scheduled reloads. A page finishing its load cannot override a manual pause. Choose **Resume** or use the shortcut to continue and restart the reload intervals.

<details>
<summary><strong>Window behavior and startup</strong></summary>

Stopping or finishing a pass keeps your original tabs. Only tabs created for playback that still match the exact configured URL are closed. Moving or closing a playback tab ends the session. If the site redirects to a different path, sign in and return to the configured dashboard path or update the playlist URL. **Play on browser startup** is off by default and starts the saved playlist at the first screen.

</details>

### Recovering playback

- **Retrying automatically.** If a page loads slowly at startup or its scroll area or target appears late, WallLoop checks periodically and again as soon as the page finishes loading. The countdown starts or resumes once the view is positioned.
- **One dashboard stays unavailable.** In a loop with multiple pages, WallLoop moves to the next page after about 30 seconds and tries the skipped page again next cycle. Single-page and one-pass playlists keep waiting. If redirected to a login screen, sign in and return to the configured dashboard path.
- **Chrome tabs are busy.** WallLoop retries explicitly refused tab edits three times over about a second. If a switch still fails during playback, it keeps the target and retries automatically. Finish moving tabs. If playback hasn't started, choose **Start** again.
- **Disconnected panel or timeout.** A visible panel reconnects and reads current state without replaying commands. Check the captured views before retrying. When the extension worker wakes it restores the original deadline; browser sleep can still delay playback.
- **Updating an unpacked extension.** Save any draft and stop playback. Use **Reload** on the existing WallLoop card in `chrome://extensions`, then refresh dashboards that had an open panel. Don't uninstall: the same extension in the same profile keeps its saved playlist.
- **Missing site access.** Review the list in **Full settings** and choose **Start** to grant the required sites. No all-sites grant is necessary.

## Grafana tips

- **The countdown moves but the page stays still.** WallLoop looks for a large scrollable area in the main frame. If it picks the wrong one, set **Advanced settings → Scroll container selector** to the CSS selector of the element that scrolls.
- **Panel titles are cut off.** Try **Automatic** with enough overlap to clear the sticky header. Use **Positions** to target specific headings.
- **Charts keep reloading.** Leave the page reload interval at `0` if the dashboard refreshes itself. Otherwise, choose at least 5 seconds. During the first 30 seconds of waiting for the current page or its elements, WallLoop skips scheduled reloads for that page. Other pages keep their own schedules.

One playlist can run per profile, with up to 32 HTTP(S) pages. Cross-frame scrolling and closed shadow roots are unsupported. Sleep, browser throttling and virtualized content can affect timing and positioning.

## Privacy and community

WallLoop stores settings in the current browser profile. It has no telemetry or remote configuration service. Dashboards still make their usual network requests. Use a read-only account on shared displays.

**Keep exports private.** JSON backups contain full URLs, names and selectors. Review imported URLs before playing. Never include signed links, tokens or live dashboard captures in public reports.

[Get help](SUPPORT.md) · [Report a bug](https://github.com/CZL-Homelab/WallLoop/issues/new?template=bug.yml) · [Suggest a feature](https://github.com/CZL-Homelab/WallLoop/issues/new?template=feature.yml) · [Security policy](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [MIT license](LICENSE)
