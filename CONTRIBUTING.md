# Contributing to WallLoop

Use a small branch and explain the behavior you changed. Include a failing example or regression test where possible. Please keep the extension loadable without a build step and avoid adding runtime dependencies or broad permissions.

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
