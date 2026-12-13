import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

const guides = ['README.md', 'docs/README.zh-CN.md', 'CONTRIBUTING.md',
  'SECURITY.md', 'SUPPORT.md', 'CODE_OF_CONDUCT.md'];

test('community guides point to existing files, images and issue forms', () => {
  for (const guide of guides) {
    const source = readFileSync(guide, 'utf8');
    for (const [, link] of source.matchAll(/(?:\]\(|(?:src|href)=")([^")\s]+)/g)) {
      if (link.startsWith('https:')) {
        const url = new URL(link);
        const template = url.searchParams.get('template');
        if (template) assert.ok(statSync(resolve('.github/ISSUE_TEMPLATE', template)).isFile());
        continue;
      }
      const [path, anchor] = link.split('#');
      const target = path ? resolve(dirname(guide), path) : guide;
      assert.ok(statSync(target).isFile(), guide + ' links to ' + link);
      if (anchor) {
        const headings = [...readFileSync(target, 'utf8').matchAll(/^#+ (.+)$/gm)]
          .map(([, title]) => title.trim().toLowerCase().replaceAll(' ', '-'));
        assert.ok(headings.includes(anchor), guide + ' links to missing ' + link);
      }
    }
  }
});

test('both READMEs show the localized editor, playback controls and current browser minimum', () => {
  const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
  for (const [path, suffix] of [['README.md', ''], ['docs/README.zh-CN.md', '-zh-CN']]) {
    const source = readFileSync(path, 'utf8');
    assert.ok(source.includes('Chrome ' + manifest.minimum_chrome_version + '+'));
    for (const name of ['playlist', 'player']) assert.ok(source.includes(name + suffix + '.png'));
  }
});
