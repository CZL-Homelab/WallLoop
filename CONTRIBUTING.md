# Contributing to WallLoop

Use a small branch and explain the behavior you changed. Include a failing example or regression test where possible. Please keep the extension loadable without a build step and avoid adding runtime dependencies or broad permissions.

## Start here

1. Read the [community guidelines](CODE_OF_CONDUCT.md) and [search existing issues](https://github.com/CZL-Homelab/WallLoop/issues). Small fixes can go directly to a pull request. For a larger change, [describe the use case](https://github.com/CZL-Homelab/WallLoop/issues/new?template=feature.yml) first.
2. Fork the repository, clone your fork and create a branch from the latest `main`. Use a separate browser profile with fictional data. Load the `extension/` directory using the [installation guide](README.md#quick-start).
3. Use `npm run demo` to exercise both document and nested scrolling. Reload the extension after editing its worker or manifest. Check both interface languages for changes to the editor.
4. Open a pull request against `CZL-Homelab/WallLoop:main` and include the checks you ran. English and Chinese are both welcome.

For security findings, use [private reporting](SECURITY.md) instead of a public pull request.

## Local workflow

Use Node.js 22 or 24 for development. From the project root run

```sh
npm ci --ignore-scripts
npm test
npx playwright install chromium --no-shell
npm run test:browser
```

On a fresh Linux machine, use `npx playwright install --with-deps chromium --no-shell` to install browser dependencies as well. For a six-minute timing check, run `npm run test:browser -- --realtime`.

The browser suite launches a temporary Chromium profile. It first loads the original manifest for editor checks. Playback runs against two synthetic HTTP pages with only their loopback origin pre-granted in a temporary copy. Verify the interactive permission prompt manually with the original extension before a release. Browser test screenshots stay in the ignored `test-results/` directory.

## Refresh the README screenshots

Run `npm run screenshots` after installing Playwright Chromium. The script uses a temporary extension copy, an isolated profile and intercepted example-domain requests. It generates English and Chinese versions of the playlist and playback controls in `test-results/`.

Review each PNG at full size. Check the addresses, labels and panel state, then copy only the four reviewed `playlist` and `player` PNGs into `docs/`. The documentation uses relative paths so it also works in forks. Keep the original filenames and update both README files if the UI changes.

## Code map

- `extension/playlist.js` validates and normalizes JSON, computes dwell times and moves the cursor.
- `extension/scroll.js` is injected as a standalone function. Keep it independent of module state.
- `extension/worker.js` serializes playback events, manages tabs and persists deadlines across worker suspension.
- `extension/index.html`, `ui.js`, `style.css` and `strings.js` implement the editor and player controls. Update both languages.
- `tests/demo.js` serves only two generated fixtures on loopback. It does not expose the repository.

## Before submitting

1. Keep private experiments outside the repo or in `local/`. Use reserved example domains in documentation.
2. Stage only the intended files. Run `npm run check:public`, `git diff --cached --check` and inspect the staged diff, including images. The script checks the Git index for common private data patterns. It cannot guarantee that all secrets have been removed.
3. Run `gitleaks git --staged --redact .` if Gitleaks is available. Check your Git author and committer email before publishing. GitHub provides a noreply address in email settings.
4. Describe the tests run and any new data access in the pull request. Never attach real exports, site details, logs, tokens, or identifying screenshots. See [SECURITY.md](SECURITY.md).
