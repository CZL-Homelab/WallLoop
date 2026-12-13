import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { dwell, initialPlaylist, move, normalize, origins, parsePositions, screenCount } from '../extension/playlist.js';

const example = JSON.parse(readFileSync(new URL('../examples/two-dashboards.json', import.meta.url)));
const first = example.pages[0];
const withPage = changes => normalize({ pages: [{ ...first, ...changes }] });

test('six minutes across seven screens, manual reverse wraps, one-shot ends', () => {
  const config = normalize(example);
  const player = { config, counts: config.pages.map(screenCount), page: 0, screen: 0, cycle: 1 };
  const sequence = [];
  let elapsed = 0;
  do {
    sequence.push([player.page, player.screen]);
    elapsed += dwell(config.pages[player.page], player.screen);
    assert.equal(move(player, 1), true);
  } while (player.cycle === 1);
  assert.deepEqual(sequence, [[0,0], [0,1], [0,2], [0,3], [0,4], [1,0], [1,1]]);
  assert.equal(elapsed, 360);
  assert.equal(player.page, 0);
  assert.equal(player.screen, 0);
  move(player, -1, true);
  assert.equal(player.page, 1);
  assert.equal(player.screen, 1);
  config.loop = false;
  assert.equal(move(player, 1), false);
});

test('the initial template has no real destination', () => {
  const config = initialPlaylist();
  assert.deepEqual(config.pages.map(screenCount), [null]);
  assert.ok(config.pages.every(page => !page.url));
  assert.throws(() => normalize(config), /badUrl/);
});

test('minimal auto config, explicit ports and deduplicated site permissions', () => {
  const url = 'http://example.org:3000/overview?from=now-6h&var-host=all#panel';
  const config = normalize({ pages: [{ url }, { url }] });
  assert.equal(screenCount(config.pages[0]), null);
  assert.equal(config.pages[0].url, url);
  assert.deepEqual(origins(config), ['http://example.org:3000/*']);
  assert.deepEqual(origins(normalize(example)), ['https://grafana.example.com/*']);
});

test('reject privileged, wildcard and credential URLs without echoing values', () => {
  for (const url of ['chrome://extensions', 'javascript:alert(1)', 'file:///tmp/test',
    'https://*.example.org/', 'https://%2A.example.org/', 'https://user@example.org',
    'https://example.org/?access%5Ftoken=sample', 'https://example.org/#/d?api_key=sample',
    'https://example.org/?X-Amz-Signature=sample']) {
    assert.throws(() => withPage({ url }), error => ['badUrl', 'credentials'].includes(error.message));
  }
});

test('discard extra fields, including any startup flag on import', () => {
  const config = normalize({ ...example, startup: true, pages: [{ ...first, other: 'value' }] });
  assert.equal(config.startup, undefined);
  assert.equal(config.pages[0].other, undefined);
  assert.deepEqual(normalize(config), config);
});

test('reject invalid shapes, page counts, intervals and flags', () => {
  for (const invalid of [null, [], {}, { pages: [null] }, { pages: [] }, { ...example, loop: 1 },
    { pages: Array(33).fill(first) }, { ...example, version: 2 }]) {
    assert.throws(() => normalize(invalid));
  }
  for (const invalid of [{ durationPerPage: 0 }, { count: NaN }, { count: 101 }, { refreshInterval: 4 },
    { overlap: -1 }, { name: '  ' }, { durationPerPage: 2.5 }, { pagination: 'unknown' }]) {
    assert.throws(() => withPage(invalid));
  }
});

test('manual positions support per-screen timing and selector whitespace', () => {
  assert.equal(parsePositions('.panel-title @ 12')[0].value, '.panel-title');
  const { pages: [page] } = withPage({ pagination: 'manual', positions: '0% @ 2\n\n720px\nmain .panel @ 30' });
  assert.deepEqual(parsePositions(page.positions).map(p => p.value), [0, 720, 'main .panel']);
  assert.deepEqual([0, 1, 2].map(i => dwell(page, i)), [2, 60, 30]);
  for (const positions of ['120%', '10vh', '0% @ 0', '-1px', '', '0% @ 3 @ 4']) {
    assert.throws(() => parsePositions(positions));
  }
});
