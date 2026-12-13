// Generate review copies only. Never open the user's profile or reach a dashboard.
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const folder = await mkdtemp(join(tmpdir(), 'wallloop-docs-'));
let context;
try {
  await cp('extension', folder, { recursive: true });
  const path = join(folder, 'manifest.json');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  manifest.host_permissions = ['https://grafana.example.com/*'];
  await writeFile(path, JSON.stringify(manifest));
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: 'en-US',
    viewport: { width: 1200, height: 940 }, deviceScaleFactor: 1.25,
    args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder],
  });
  await context.route(/^https?:/, route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'https://grafana.example.com') return route.abort();
    const height = url.pathname.includes('example-a') ? 500 : 200;
    return route.fulfill({ contentType: 'text/html', body:
      '<!doctype html><body style="margin:0;height:' + height + 'vh"></body>' });
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const ui = await context.newPage();
  await ui.goto(new URL('index.html', worker.url()).href);
  await ui.locator('article').first().waitFor();
  ui.on('dialog', dialog => dialog.accept());
  await ui.setInputFiles('#file', 'examples/two-dashboards.json');
  await ui.locator('#notice').getByText(/Draft imported/).waitFor();
  const urls = await ui.locator('[name=url]').evaluateAll(inputs => inputs.map(i => i.value));
  assert.deepEqual(urls, ['https://grafana.example.com/d/example-a/overview?kiosk',
    'https://grafana.example.com/d/example-b/services?kiosk']);
  for (const [suffix, first, second] of [
    ['', 'Infrastructure overview', 'Service health'],
    ['-zh-CN', '基础设施概览', '服务健康状况'],
  ]) {
    if (suffix) await ui.click('#language');
    await ui.locator('[name=name]').first().fill(first);
    await ui.locator('[name=name]').last().fill(second);
    await ui.click('#save');
    await ui.locator('#notice').getByText(/Saved in|已保存/).waitFor();
    await ui.reload();
    await ui.getByText('06:00').waitFor();
    await ui.mouse.move(0, 0);
    const capture = name => ({ path: 'test-results/' + name + suffix + '.png', animations: 'disabled' });
    await ui.screenshot(capture('playlist'));
    await ui.click('#play');
    await ui.locator('#status.playing').waitFor();
    for (const index of [2, 3]) {
      await ui.click('[data-command=next]');
      await ui.locator('#current').getByText(index + ' / 5').waitFor();
    }
    await ui.mouse.move(0, 0);
    await ui.locator('#time').getByText('00:59').waitFor();
    const top = await ui.locator('.summary').boundingBox();
    const controls = await ui.locator('#live').boundingBox();
    await ui.screenshot({ ...capture('player'), clip: { ...top, height: top.height + controls.height } });
    await ui.click('[data-command=stop]');
    await ui.locator('#play').waitFor();
  }
  console.log('Review the four playlist and player PNGs in test-results/ before copying to docs/.');
} finally {
  await context?.close();
  await rm(folder, { recursive: true, force: true });
}
