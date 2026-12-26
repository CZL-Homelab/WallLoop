import assert from 'node:assert/strict';
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { demo } from './demo.js';

const realtime = process.argv.includes('--realtime');
const { origin, server } = await demo();
const folder = await mkdtemp(join(tmpdir(), 'wallloop-'));
const errors = [];

async function launch(dir) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, locale: 'en-US',
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
  });
  context.on('weberror', error => errors.push(error.error().message));
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 10000 });
    const ui = await context.newPage();
    await ui.goto(new URL('index.html', worker.url()).href);
    await ui.locator('#pages article').first().waitFor({ timeout: 5000 });
    return { context, ui, worker };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function until(predicate, message, timeout = 8000) {
  const end = Date.now() + timeout;
  do {
    if (await predicate()) return;
    await delay(100);
  } while (Date.now() < end);
  throw new Error(message);
}

async function importExample(ui) {
  ui.once('dialog', dialog => dialog.accept());
  await ui.setInputFiles('#file', 'examples/two-dashboards.json');
  await until(async () => (await ui.locator('[name=url]').first().inputValue()).includes('example.com'), 'Import failed');
}

async function editorTest() {
  const { context, ui } = await launch(resolve('extension'));
  try {
    await ui.setViewportSize({ width: 1366, height: 850 });
    await mkdir('test-results', { recursive: true });
    assert.equal(await ui.locator('article').count(), 1);
    assert.equal(await ui.locator('[name=pagination]').inputValue(), 'auto');
    assert.ok(!await ui.locator('#fullscreen').isChecked());
    await ui.screenshot({ path: 'test-results/desktop.png', animations: 'disabled' });
    await ui.click('#language');
    await ui.screenshot({ path: 'test-results/zh-CN.png', animations: 'disabled' });
    await ui.setViewportSize({ width: 390, height: 844 });
    await ui.screenshot({ path: 'test-results/narrow.png', fullPage: true });
    assert.ok(await ui.evaluate(() => document.body.scrollWidth <= innerWidth));
    await ui.click('#play');
    await ui.locator('article.error').waitFor({ timeout: 2000 });
    assert.equal(await ui.evaluate(() => document.activeElement.name), 'url');
    assert.ok(await ui.locator('article.error .card-problem').isVisible());
    await ui.click('#add');
    assert.equal(await ui.locator('article').count(), 2);
    await ui.locator('[data-do=up]').last().click();
    assert.equal(await ui.locator('[name=name]').first().inputValue(), 'Dashboard B');
    await ui.locator('[data-do=remove]').nth(1).click();
    await importExample(ui);
    await ui.click('#save');
    await until(async () => /Saved|已保存/.test(await ui.locator('#notice').innerText()), 'Playlist was not saved');
    await ui.reload();
    assert.equal(await ui.locator('[name=name]').nth(1).inputValue(), 'Dashboard B');
    assert.equal(await ui.locator('#time').innerText(), '06:00');
    ui.once('dialog', dialog => dialog.accept());
    const downloaded = ui.waitForEvent('download', { timeout: 3000 });
    await ui.click('#export');
    const backup = await downloaded;
    assert.equal(backup.suggestedFilename(), 'wallloop.local.json');
    const exported = JSON.parse(await readFile(await backup.path(), 'utf8'));
    assert.equal(exported.pages.length, 2);
    assert.equal(exported.startup, undefined);
    assert.deepEqual(exported, await ui.evaluate(async () => (await chrome.storage.local.get('config')).config));
    assert.equal(await ui.evaluate(async () => (await chrome.permissions.getAll()).origins.length), 0);
    await ui.evaluate(() => chrome.storage.local.set({ startup: true }));
    await until(() => ui.locator('#startup').isChecked(), 'Startup switch was stale in an open editor');
    await ui.evaluate(() => chrome.storage.local.set({ startup: false }));
    await until(async () => !await ui.locator('#startup').isChecked(), 'Startup switch did not reset');
    await ui.locator('[name=name]').first().fill('Local draft');
    await ui.evaluate(() => chrome.storage.local.set({ startup: true }));
    await ui.click('#save');
    await until(async () => /updated elsewhere|已在别处更新/.test(await ui.locator('#notice').innerText()),
      'A stale draft must not overwrite the startup preference');
    assert.equal(await ui.evaluate(async () => (await chrome.storage.local.get('startup')).startup), true);
    console.log('Unmodified extension loaded. Responsive editor, import, export, save and zero initial host grants passed.');
  } finally { await context.close(); }
}

async function preparePlayback() {
  // Headless Chromium cannot answer the optional permission prompt. Grant
  // only the local fixture in an isolated test copy, never the source tree.
  await cp('extension', folder, { recursive: true });
  const path = join(folder, 'manifest.json');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  manifest.host_permissions = [origin + '/*'];
  manifest.permissions.push('tabs');
  delete manifest.optional_permissions;
  await writeFile(path, JSON.stringify(manifest));
  // Headless Chromium cannot click browser chrome. Expose the same toolbar handler in this copy.
  await appendFile(join(folder, 'worker.js'), `
    globalThis.testToolbar = toolbar;
    chrome.runtime.onConnect.addListener(port => { globalThis.testPort = port; });
  `);
}

async function slowStartTest() {
  const { context, ui } = await launch(folder);
  const state = () => ui.evaluate(async () => (await chrome.storage.session.get('player')).player);
  const send = (type, config) => ui.evaluate(message => chrome.runtime.sendMessage(message), { type, config });
  const config = { fullscreen: false, pages: [
    { url: origin + '/a', pagination: 'fixed', count: 4, durationPerPage: 2 },
    { url: origin + '/b' },
  ] };
  const tab = await context.newPage();
  // Keep a real tab in "loading" even though its dashboard is already visible.
  const hold = async () => {
    const { promise, resolve } = Promise.withResolvers();
    await tab.route('**/slow.png', async route => {
      await promise;
      await route.fulfill({ status: 204 });
    }, { times: 1 });
    await tab.route(origin + '/a', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + '<img src="/slow.png">' });
    }, { times: 1 });
    await tab.goto(origin + '/a', { waitUntil: 'domcontentloaded' });
    return resolve;
  };
  try {
    const release = await hold();
    await send('start', config);
    const initial = await state();
    assert.equal(initial.problem, 'loading');
    await delay(13500);
    const pending = await state();
    assert.equal(await ui.innerText('#status'), 'Retrying automatically');
    assert.equal((await ui.innerText('[data-command=toggle]')).trim(), 'Pause');
    const releasedAt = Date.now();
    release();
    await tab.waitForLoadState('load');
    await until(async () => {
      const p = await state();
      return !p.paused && !p.problem && p.page === 0 && p.screen === 0 && p.due > Date.now();
    }, 'A completed cold start stayed stuck after the old 12s timeout: ' +
      JSON.stringify({ paused: pending.paused, problem: pending.problem, probeAt: pending.probeAt }), 4000);
    assert.ok(!pending.paused && pending.probeAt && !pending.due);
    assert.ok((await state()).due >= releasedAt + 2000, 'Loading consumed the first dwell');
    assert.deepEqual((await state()).tabs, initial.tabs);
    await until(async () => (await state()).screen === 1, 'Recovered playback did not advance');
    await send('stop');

    const complete = await hold();
    await send('start', config);
    assert.equal((await state()).problem, 'loading');
    await send('toggle');
    complete();
    await tab.waitForLoadState('load');
    await delay(1100);
    const paused = await state();
    assert.ok(paused.paused && !paused.due && !paused.probeAt);
    assert.equal(paused.problem, '');
    assert.equal(await ui.innerText('#status'), 'Paused');
    assert.equal(await ui.evaluate(async () => !!await chrome.alarms.get('wallloop.tick')), false);
    await send('toggle');
    await until(async () => (await state()).due, 'Explicit resume after loading failed');
    await send('stop');
    console.log('Cold start over 12s, automatic recovery and explicit pause during loading passed.');
  } finally { await context.close(); }
}

async function delayedLayoutTest() {
  const { context, ui } = await launch(folder);
  const state = () => ui.evaluate(async () => (await chrome.storage.session.get('player')).player);
  const send = (type, config) => ui.evaluate(message => chrome.runtime.sendMessage(message), { type, config });
  const first = { url: origin + '/a', pagination: 'manual', positions: '#late\n#panel-2' };
  const second = { url: origin + '/b', pagination: 'fixed', count: 1, durationPerPage: 2 };
  // Age just the persisted wait. Let the normal timer run without firing a
  // load event or bypassing the worker's queue, tab checks or navigation.
  const ageWait = () => ui.evaluate(async () => {
    const { player } = await chrome.storage.session.get('player');
    player.waitingSince = Date.now() - 31000;
    player.settleUntil = Date.now() - 1000;
    await chrome.storage.session.set({ player });
    return player.probeAt;
  });
  try {
    const tab = await context.newPage();
    await tab.goto(first.url);
    const background = await context.newPage();
    await background.goto(second.url);
    const loadedAt = page => page.evaluate(() => performance.timeOrigin);
    const [visibleLoad, backgroundLoad] = await Promise.all([loadedAt(tab), loadedAt(background)]);
    await send('start', { fullscreen: false, pages: [first, second].map(page => ({ ...page, refreshInterval: 5 })) });
    await until(async () => {
      try { return await loadedAt(background) > backgroundLoad; } catch { return false; }
    }, 'A missing target blocked another dashboard’s scheduled reload');
    assert.equal(await loadedAt(tab), visibleLoad, 'A scheduled reload interrupted the pending layout');
    assert.equal((await state()).problem, 'noTarget');
    await send('stop');
    await background.close();

    await send('start', { fullscreen: false, pages: [first, second] });
    const initial = await state();
    assert.equal(initial.problem, 'noTarget');
    await ageWait();
    await until(async () => {
      const p = await state();
      return p?.page === 1 && p.cycle === 1 && p.due && !p.problem;
    }, 'A missing target blocked the rest of the loop');
    await tab.evaluate(() => { document.querySelector('#panel-3').id = 'late'; });
    await until(async () => {
      const p = await state();
      return p?.page === 0 && p.cycle === 2 && p.screen === 0 && p.due && !p.problem;
    }, 'A skipped dashboard did not rejoin the next loop');
    assert.deepEqual((await state()).tabs, initial.tabs);
    assert.ok(await tab.evaluate(() => scrollY === 2 * innerHeight));
    await send('stop');

    for (const [loop, pages] of [[true, [first]], [false, [first, second]]]) {
      await tab.evaluate(() => { document.querySelector('#late').id = 'panel-3'; });
      await send('start', { fullscreen: false, loop, pages });
      assert.equal((await state()).problem, 'noTarget');
      const probe = await ageWait();
      await until(async () => (await state()).probeAt > probe, 'A long wait lost its fallback timer');
      const waiting = await state();
      assert.ok(!waiting.paused && !waiting.due && waiting.page === 0 && waiting.cycle === 1);
      await tab.evaluate(() => { document.querySelector('#panel-3').id = 'late'; });
      await until(async () => {
        const p = await state();
        return p.page === 0 && p.screen === 0 && !p.problem && p.due && !p.paused;
      }, 'A late DOM target without a new load event did not resume playback');
      await send('stop');
    }
    console.log('Skipping a stalled page, retrying next cycle and late DOM recovery without load events passed.');
  } finally { await context.close(); }
}

async function playbackTest() {
  const { context, ui } = await launch(folder);
  const state = () => ui.evaluate(async () => (await chrome.storage.session.get('player')).player);
  const command = name => ui.locator('[data-command=' + name + ']').evaluate(button => button.click());
  const dashboard = i => context.pages().find(page => page.url() === origin + (i ? '/b' : '/a'));
  const waitScreen = async (page, screen, timeout, offset = screen) => {
    await until(async () => {
      const p = await state();
      const tab = dashboard(page);
      if (!tab || p?.page !== page || p.screen !== screen || p.problem || (!p.due && !p.paused)) return false;
      const active = await ui.evaluate(async id => (await chrome.tabs.get(id)).active, p.tabs[page]);
      return (active || p.paused) && await tab.evaluate(([nested, expected]) => {
        const scroller = nested ? document.querySelector('main') : document.scrollingElement;
        return Math.abs(scroller.scrollTop - expected * scroller.clientHeight) < 2;
      }, [page, offset]);
    }, 'Wrong tab or scroll offset on page ' + page + ', screen ' + screen, timeout);
  };
  try {
    await importExample(ui);
    for (let i = 0; i < 2; i++) {
      await ui.locator('[name=url]').nth(i).fill(origin + (i ? '/b' : '/a'));
      if (!realtime) await ui.locator('[name=durationPerPage]').nth(i).fill('1');
    }
    await ui.click('#play');
    await waitScreen(0, 0);
    const started = Date.now();
    const initial = await state();
    for (const [page, screen] of [[0,1], [0,2], [0,3], [0,4], [1,0], [1,1], [0,0]]) {
      await waitScreen(page, screen, realtime ? 72000 : 5000);
      console.log('Reached', page ? 'B' : 'A', screen + 1, 'at', Math.round((Date.now() - started) / 1000) + 's');
    }
    assert.equal((await state()).cycle, 2);
    assert.deepEqual((await state()).tabs, initial.tabs);
    if (realtime) assert.ok(Date.now() - started >= 358000);
    await command('toggle');
    await until(async () => (await state()).paused, 'Pause failed');
    const pausedScreen = await state();
    await delay(1250);
    await waitScreen(pausedScreen.page, pausedScreen.screen);
    const previousPage = pausedScreen.screen ? pausedScreen.page : 1 - pausedScreen.page;
    const previousScreen = pausedScreen.screen ? pausedScreen.screen - 1 : pausedScreen.counts[previousPage] - 1;
    await command('previous');
    await waitScreen(previousPage, previousScreen);
    await command('next');
    await waitScreen(pausedScreen.page, pausedScreen.screen);
    await command('toggle');
    await until(async () => !(await state()).paused, 'Resume failed');
    await command('stop');
    await until(() => !dashboard(0) && !dashboard(1), 'Playback tabs did not close');
    await ui.locator('[name=pagination]').first().selectOption('auto');
    await ui.locator('[name=durationPerPage]').first().fill('15');
    await ui.locator('[name=pagination]').last().selectOption('manual');
    await ui.locator('.position-text summary').last().click();
    await ui.locator('[name=positions]').last().fill('.scroll-area > #panel-2 @ 10\n0px');
    await ui.locator('.advanced summary').last().click();
    await ui.locator('[name=container]').last().fill('.scroll-area');
    await ui.locator('[name=refreshInterval]').last().fill('5');
    await ui.click('#fullscreen');
    await ui.click('#play');
    await waitScreen(0, 0);
    assert.equal((await state()).counts[0], 5);
    await command('next');
    await waitScreen(0, 1);
    await command('previous');
    await waitScreen(0, 0);
    await command('previous');
    await waitScreen(1, 1, 5000, 0);
    await command('previous');
    await waitScreen(1, 0, 5000, 1);
    const before = await dashboard(1).evaluate(() => performance.timeOrigin);
    await until(async () => {
      try { return await dashboard(1).evaluate(() => performance.timeOrigin) > before; }
      catch { return false; }
    }, 'Independent reload failed');
    await waitScreen(1, 0, 5000, 1);
    await dashboard(1).close();
    await until(async () => !(await state()), 'Tab loss did not stop playback');
    assert.ok(dashboard(0));
    console.log('Pause, resume, reverse, auto, manual, nested scrolling, reload and tab loss passed.');

    // Keep an unrelated tab open and verify it survives a one-pass playlist.
    const unrelated = dashboard(0);
    await ui.locator('[data-do=remove]').first().click();
    await ui.locator('[name=pagination]').selectOption('auto');
    await ui.locator('[name=container]').fill('');
    await ui.locator('[name=overlap]').fill('60');
    await ui.locator('[name=durationPerPage]').fill('1');
    await ui.locator('[name=refreshInterval]').fill('0');
    await ui.click('#loop');
    await ui.click('#play');
    await until(async () => (await state())?.counts[0] === 3, 'Nested auto page count with overlap failed');
    await until(async () => dashboard(1)?.evaluate(() => {
      const box = document.querySelector('main');
      return box.scrollTop === box.clientHeight - 60;
    }), 'Overlap was not applied');
    await until(async () => !(await state()) && !dashboard(1), 'Single pass did not finish');
    assert.ok(!unrelated.isClosed());
    await ui.locator('[name=durationPerPage]').fill('30');
    await ui.click('#play');
    await until(async () => (await state())?.due && dashboard(1), 'Second playback failed');
    const navigated = dashboard(1);
    await navigated.goto(origin + '/a');
    await until(async () => (await state())?.problem === 'redirect', 'Unrelated route was still controlled');
    await command('stop');
    await until(async () => !(await state()), 'Stop after navigation failed');
    await ui.evaluate(() => chrome.runtime.sendMessage({ type: 'stop' }));
    assert.ok(!navigated.isClosed(), 'Stop closed a tab that navigated elsewhere');
    console.log('Nested automatic detection, overlap, single pass and unrelated tab isolation passed.');
  } catch (error) {
    console.error(await ui.locator('#problem').innerText(), await ui.locator('#notice').innerText(),
      (await state()) && (({ page, screen, problem }) => ({ page, screen, problem }))(await state()), errors);
    for (const [index, tab] of [dashboard(0), dashboard(1)].entries()) if (tab) {
      console.error(index, await tab.evaluate(nested => {
        const node = nested ? document.querySelector('main') : document.scrollingElement;
        return { top: node.scrollTop, height: node.clientHeight };
      }, index));
    }
    throw error;
  } finally { await context.close(); }
}

async function pickerTest() {
  const { context, ui } = await launch(folder);
  const card = index => ui.locator('#pages article').nth(index);
  const openPicker = async index => {
    const opened = context.waitForEvent('page', { timeout: 8000 });
    await card(index).locator('[data-do=pick]').click();
    const page = await opened;
    await page.getByRole('button', { name: 'Capture current view' }).waitFor({ timeout: 8000 });
    return page;
  };
  const capture = page => page.getByRole('button', { name: 'Capture current view' }).click();
  const scroll = (page, nested, offset) => page.evaluate(([nested, offset]) => {
    (nested ? document.querySelector('main') : document.scrollingElement).scrollTop = offset;
  }, [nested, offset]);
  try {
    await ui.click('#add');
    await card(0).locator('[name=url]').fill(origin + '/a');
    await card(1).locator('[name=url]').fill(origin + '/b');
    const originalTab = await context.newPage();
    await originalTab.goto(origin + '/a');
    const tabCount = context.pages().length;
    await card(0).locator('[data-do=pick]').click();
    await originalTab.getByRole('button', { name: 'Capture current view' }).waitFor({ timeout: 8000 });
    assert.equal(context.pages().length, tabCount);
    await originalTab.getByRole('button', { name: 'Cancel', exact: true }).click();
    await originalTab.locator('[data-wallloop-picker]').waitFor({ state: 'detached', timeout: 5000 });
    assert.ok(!originalTab.isClosed());
    await originalTab.close();
    const abandoned = await openPicker(0);
    await capture(abandoned);
    await abandoned.getByRole('button', { name: 'Cancel', exact: true }).click();
    await until(() => abandoned.isClosed(), 'Cancel did not close the preview');
    assert.equal(await card(0).locator('[name=pagination]').inputValue(), 'auto');

    const navigated = await openPicker(0);
    await capture(navigated);
    await navigated.goto(origin + '/b');
    await until(() => card(0).locator('[data-do=pick]').isEnabled(), 'Navigation left the picker busy');
    assert.equal(await card(0).locator('[name=pagination]').inputValue(), 'auto');
    await navigated.close();

    const documentPreview = await openPicker(0);
    await scroll(documentPreview, false, 275);
    await capture(documentPreview);
    await documentPreview.getByRole('button', { name: 'Use these positions' }).click();
    await until(() => documentPreview.isClosed(), 'Document preview did not close');

    const replacePreview = await openPicker(0);
    await scroll(replacePreview, false, 245);
    await capture(replacePreview);
    await replacePreview.getByRole('checkbox', { name: /Keep the 1 existing views/ }).uncheck();
    await replacePreview.getByRole('button', { name: 'Use these positions' }).click();
    await until(() => replacePreview.isClosed(), 'Replacement preview did not close');

    const nestedPreview = await openPicker(1);
    await scroll(nestedPreview, true, 330);
    await nestedPreview.getByRole('spinbutton', { name: 'Seconds for this view (optional)' }).fill('12');
    await capture(nestedPreview);
    await capture(nestedPreview);
    await nestedPreview.getByRole('button', { name: 'Undo last capture' }).click();
    await scroll(nestedPreview, true, 70);
    await capture(nestedPreview);
    assert.equal(await nestedPreview.getByRole('status').innerText(), 'Views captured: 2');
    await nestedPreview.getByRole('button', { name: 'Use these positions' }).click();
    await until(() => nestedPreview.isClosed(), 'Nested preview did not close');

    const appendPreview = await openPicker(1);
    assert.ok(await appendPreview.getByRole('checkbox', { name: /Keep the 2 existing views/ }).isChecked());
    assert.equal(await appendPreview.evaluate(() => document.querySelector('main').scrollTop), 70);
    await scroll(appendPreview, true, 120);
    await capture(appendPreview);
    await scroll(appendPreview, true, 210);
    await capture(appendPreview);
    await appendPreview.getByRole('button', { name: 'Use these positions' }).click();
    await until(() => appendPreview.isClosed(), 'Append preview did not close');
    const rows = card(1).locator('.position-list li');
    await rows.nth(2).getByRole('button', { name: 'Move view up' }).click();
    await rows.nth(3).getByRole('button', { name: 'Remove view' }).click();
    await rows.nth(1).locator('input').fill('0');
    await ui.click('#save');
    assert.ok(await card(1).locator('.card-problem').isVisible());
    await rows.nth(1).locator('input').fill('9');
    await ui.setViewportSize({ width: 390, height: 844 });
    assert.ok(await ui.evaluate(() => document.body.scrollWidth <= innerWidth));

    await ui.click('#save');
    await until(async () => (await ui.locator('#notice').innerText()).includes('Saved'), 'Captured playlist was not saved');
    await ui.reload();
    assert.equal(await card(0).locator('[name=pagination]').inputValue(), 'manual');
    assert.equal(await card(0).locator('[name=positions]').inputValue(), '245px');
    assert.equal(await card(1).locator('[name=positions]').inputValue(), '330px @ 12\n120px @ 9\n70px');
    assert.equal(await card(1).locator('[name=container]').inputValue(), 'main');

    const waitOffset = (index, screen, offset) => until(async () => {
      const player = await ui.evaluate(async () => (await chrome.storage.session.get('player')).player);
      const page = context.pages().find(page => page.url() === origin + (index ? '/b' : '/a'));
      return page && player?.page === index && player.screen === screen && !player.problem && player.due
        && await page.evaluate(([nested, offset]) =>
          (nested ? document.querySelector('main') : document.scrollingElement).scrollTop === offset, [index, offset]);
    }, `Captured screen ${index}/${screen} did not play at offset ${offset}`);
    await ui.click('#play');
    await waitOffset(0, 0, 245);
    await ui.click('[data-command=next]');
    await waitOffset(1, 0, 330);
    const remaining = await ui.evaluate(async () => (await chrome.storage.session.get('player')).player.due - Date.now());
    assert.ok(remaining > 0 && remaining <= 12000);
    await ui.click('[data-command=next]');
    await waitOffset(1, 1, 120);
    await ui.click('[data-command=next]');
    await waitOffset(1, 2, 70);
    console.log('Visual capture, append, reorder, remove, cancel, undo, per-screen timing, saving and playback passed.');
  } finally { await context.close(); }
}

async function toolbarTest() {
  const { context, ui: firstEditor, worker } = await launch(folder);
  try {
    const tab = await context.newPage();
    await tab.goto(origin + '/a');
    const inspect = await context.newCDPSession(tab);
    await inspect.send('DOM.enable');
    const action = (page = tab) => worker.evaluate(async url => {
      const [tab] = await chrome.tabs.query({ url });
      await globalThis.testToolbar(tab);
    }, page.url());
    const panel = tab.locator('[data-wallloop-panel]');
    const shadowNode = async (selector, protocol = inspect) => {
      // Chromium's debugger can operate the closed shadow DOM without exposing it to the site.
      const { root } = await protocol.send('DOM.getDocument', { depth: -1, pierce: true });
      const { nodeId } = await protocol.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-wallloop-panel]' });
      const { node } = await protocol.send('DOM.describeNode', { nodeId });
      const { nodeId: control } = await protocol.send('DOM.querySelector', {
        nodeId: node.shadowRoots[0].nodeId, selector,
      });
      return control;
    };
    const panelHTML = async role => (await inspect.send('DOM.getOuterHTML', {
      nodeId: await shadowNode('[role="' + role + '"]'),
    })).outerHTML;
    const click = async (key, page = tab, protocol = inspect) => {
      const control = await shadowNode('[data-control="' + key + '"]', protocol);
      const { model: { border } } = await protocol.send('DOM.getBoxModel', { nodeId: control });
      await page.mouse.click((border[0] + border[4]) / 2, (border[1] + border[5]) / 2);
    };

    const pageCount = context.pages().length;
    await action();
    await panel.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(context.pages().length, pageCount);
    assert.equal(await panel.evaluate(el => el.shadowRoot), null);
    const initial = await panel.boundingBox();
    await tab.mouse.move(initial.x + 55, initial.y + 18);
    await tab.mouse.down();
    await tab.mouse.move(initial.x - 60, initial.y + 125, { steps: 5 });
    await tab.mouse.up();
    const moved = await panel.boundingBox();
    assert.ok(moved.x < initial.x && moved.y > initial.y);
    await action();
    await panel.waitFor({ state: 'hidden', timeout: 5000 });
    await action();
    await panel.waitFor({ state: 'visible', timeout: 5000 });
    assert.deepEqual(await panel.boundingBox(), moved);
    const opened = context.waitForEvent('page', { timeout: 5000 });
    await click('settings');
    const settings = await opened;
    const editorUrl = firstEditor.url();
    await settings.waitForURL(editorUrl);
    assert.ok(await panel.isVisible());
    await settings.close();
    await firstEditor.close();

    await tab.bringToFront();
    const added = context.waitForEvent('page', { timeout: 5000 });
    await click('addCurrent');
    const ui = await added;
    await ui.waitForURL(editorUrl);
    await until(async () => (await ui.locator('[name=url]').inputValue()) === tab.url(), 'Current URL was not copied into the draft');
    assert.equal(await ui.locator('[name=name]').inputValue(), 'Dashboard A');
    await ui.locator('[name=name]').fill('My dashboard');
    assert.equal(context.pages().filter(page => page.url() === ui.url()).length, 1);
    await tab.bringToFront();
    await click('addCurrent');
    await until(async () => (await ui.locator('#notice').innerText()).includes('already'), 'Duplicate page was not detected');
    assert.equal(await ui.locator('article').count(), 1);
    assert.equal(await ui.locator('[name=name]').inputValue(), 'My dashboard');
    await ui.click('#save');
    await until(() => ui.locator('#notice').innerText().then(text => text.includes('Saved')), 'Playlist was not saved');

    const getLocal = () => ui.evaluate(() => chrome.storage.local.get(['config', 'quickCaptures']));
    const countBeforeCapture = context.pages().length;
    await tab.bringToFront();
    for (const top of [175, 410]) {
      await tab.evaluate(top => { document.scrollingElement.scrollTop = top; }, top);
      await click('capture');
      await until(async () => (await getLocal()).quickCaptures.at(-1)?.top === top, 'Capture did not use the current tab offset');
    }
    assert.equal(context.pages().length, countBeforeCapture);
    const download = tab.waitForEvent('download', { timeout: 5000 });
    await click('exportPositions');
    const exported = await download;
    const contents = JSON.parse(await readFile(await exported.path(), 'utf8'));
    assert.equal(contents.pages[0].positions, '175px\n410px');
    assert.deepEqual(contents.capturedMetrics.map(item => item.top), [175, 410]);
    await click('saveCaptures');
    await until(async () => (await getLocal()).config.pages[0].positions === '175px\n410px', 'One-click save did not persist positions');
    assert.ok((await getLocal()).config.pages[0].positionMetrics[410].height > 0);
    assert.equal((await getLocal()).quickCaptures.length, 0);
    assert.equal(context.pages().length, countBeforeCapture);

    const state = () => ui.evaluate(async () => (await chrome.storage.session.get('player')).player);
    await tab.bringToFront();
    await click('play');
    await until(async () => (await state())?.due, 'Panel did not start the saved playlist');
    assert.equal((await state()).createdTabs.length, 0);
    assert.equal(await tab.evaluate(() => document.scrollingElement.scrollTop), 175);
    await tab.bringToFront();
    await click('toggle');
    await until(async () => (await state())?.paused, 'Panel did not pause playback');
    await click('next');
    await until(async () => (await state())?.screen === 1, 'Panel did not advance playback');
    await click('stop');
    await until(async () => !(await state()), 'Panel did not stop playback');
    assert.ok(!tab.isClosed());

    // Exercise the same floating controls with Chrome temporarily refusing tab edits.
    // Fault injection runs only in the isolated test worker, never in the extension.
    const block = (method, failures) => worker.evaluate(([method, failures]) => {
      const original = chrome.tabs[method];
      chrome.tabs[method] = async (...args) => {
        if (--failures === 0) chrome.tabs[method] = original;
        throw new Error('Tabs cannot be edited right now (user may be dragging a tab).');
      };
    }, [method, failures]);
    const { config } = await getLocal();
    const first = { ...config.pages[0], positions: '175px', durationPerPage: 3 };
    const two = { ...config, pages: [first, { ...first, url: origin + '/b' }] };
    const setConfig = config => ui.evaluate(config => chrome.storage.local.set({ config }), config);
    const session = () => ui.evaluate(() => chrome.storage.session.get(['player', 'problem']));
    await setConfig(two);
    await block('create', 2);
    await click('play');
    await until(async () => {
      const { player, problem } = await session();
      return player?.due || problem;
    }, 'Play never settled after a temporary tab lock');
    assert.ok((await state())?.due, 'Play was lost after a temporary tab lock: ' + await panelHTML('alert'));
    assert.equal((await state()).createdTabs.length, 1);
    assert.equal(context.pages().length, countBeforeCapture + 1);
    // No button press: let the first dwell expire while Chrome refuses
    // activation and the floating panel loses its background connection.
    await block('update', 8);
    await worker.evaluate(() => globalThis.testPort.disconnect());
    await until(async () => (await state())?.problem === 'tabsBusy', 'A blocked transition lost the running session');
    const pending = await state();
    assert.ok(!pending.paused && pending.needsActivation && pending.probeAt && !pending.due);
    await until(async () => (await panelHTML('alert')).includes('busy')
      && (await panelHTML('status')).includes('Retrying automatically'), 'The panel did not show automatic recovery');
    await until(async () => {
      const p = await state();
      return p?.page === 1 && p.due && !p.paused && !p.problem
        && await ui.evaluate(async id => (await chrome.tabs.get(id)).active, p.tabs[1]);
    }, 'A pending dashboard did not activate automatically');
    await block('update', 1);
    await until(async () => {
      const p = await state();
      return p?.cycle === 2 && p.page === 0 && p.due && !p.paused && !p.problem;
    }, 'A brief tab lock stopped the automatic return to the first dashboard');
    // This editor was opened via #add=...; Chrome retains it in sender.url.
    assert.equal(await ui.evaluate(() => chrome.runtime.sendMessage({ type: 'stop' })), true);
    await until(() => context.pages().length === countBeforeCapture, 'Playback left a duplicate tab');
    assert.ok(!tab.isClosed());
    await tab.bringToFront();
    await setConfig({ ...config, pages: [{ ...first, url: 'https://example.com/' }] });
    await click('play');
    await until(async () => (await session()).problem === 'permission', 'Missing grant was not identified');
    assert.equal(context.pages().length, countBeforeCapture);
    await setConfig({ ...config, pages: [{ ...config.pages[0], durationPerPage: 4 }] });
    await click('play');
    await until(async () => (await state())?.due && !(await session()).problem, 'A corrected playlist could not start');

    // Actually stop the MV3 worker mid-dwell. The open panel wakes it on
    // reconnect. The original deadline must survive without a 30s alarm wait.
    const sw = await context.newCDPSession(tab);
    let version;
    let stopped = false;
    sw.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
      for (const v of versions) if (v.scriptURL === worker.url()) {
        version = v;
        if (v.runningStatus === 'stopped') stopped = true;
      }
    });
    await sw.send('ServiceWorker.enable');
    await until(() => version?.runningStatus === 'running', 'Worker not running');
    const deadline = (await state()).due;
    await sw.send('ServiceWorker.stopWorker', { versionId: version.versionId });
    await until(() => stopped && version.runningStatus === 'running', 'Panel did not wake the worker');
    await until(async () => (await state())?.screen === 1, 'A worker restart lost the next screen');
    assert.ok(Date.now() - deadline < 3500, 'Restart reset the screen timer');
    assert.equal(await tab.evaluate(() => document.scrollingElement.scrollTop), 410);
    await sw.detach();
    await click('stop');
    await until(async () => !(await state()), 'Stop after recovery failed');
    await setConfig(config);
    console.log('Real MV3 worker stop, wake and automatic progression at the saved deadline passed.');
    assert.deepEqual((await getLocal()).config, config);
    console.log('Floating play, automatic tab recovery, panel reconnect, grant check and draft-editor stop passed.');
    await click('close');
    await panel.waitFor({ state: 'hidden', timeout: 5000 });

    const extra = await context.newPage();
    await extra.goto(origin + '/b');
    await ui.click('#readWindow');
    await until(async () => (await ui.locator('article').count()) === 2, 'The editor did not import the current window tabs');
    assert.equal(await ui.locator('[name=url]').last().inputValue(), extra.url());
    await ui.click('#readWindow');
    await until(async () => (await ui.locator('#notice').innerText()).includes('No new'), 'Duplicate tabs were imported');
    assert.equal(await ui.locator('article').count(), 2);

    const nestedProtocol = await context.newCDPSession(extra);
    await nestedProtocol.send('DOM.enable');
    await extra.bringToFront();
    await action(extra);
    await extra.locator('[data-wallloop-panel]').waitFor({ timeout: 5000 });
    await extra.evaluate(() => { document.querySelector('main').scrollTop = 260; });
    // Lose the acknowledgement after a successful write: recovery must not
    // capture twice, or leave the control permanently busy.
    await worker.evaluate(() => {
      const port = globalThis.testPort;
      const post = port.postMessage.bind(port);
      port.postMessage = data => data.done === 'capture' ? port.disconnect() : post(data);
    });
    await click('capture', extra, nestedProtocol);
    await until(async () => (await getLocal()).quickCaptures.some(item => item.container === 'main' && item.top === 260),
      'The floating controls did not capture the nested scroll area');
    await delay(1500);
    assert.equal((await getLocal()).quickCaptures.length, 1);
    await click('saveCaptures', extra, nestedProtocol);
    await until(async () => (await getLocal()).quickCaptures.length === 0, 'Lost acknowledgement left panel busy');
    assert.equal((await getLocal()).config.pages.at(-1).positions, '260px');

    const fallback = context.waitForEvent('page', { timeout: 5000 });
    await worker.evaluate(async () => {
      const tab = await chrome.tabs.create({ url: 'about:blank' });
      await globalThis.testToolbar(tab);
    });
    await fallback;
    await until(() => context.pages().filter(page => page.url() === ui.url()).length === 2,
      'Toolbar did not open the editor on a restricted page');
    console.log('Floating controls, in-place capture, export, save, playback reuse, window tab import and restricted-page fallback passed.');
  } finally { await context.close(); }
}

try {
  await preparePlayback();
  await slowStartTest();
  await delayedLayoutTest();
  await editorTest();
  await playbackTest();
  await pickerTest();
  await toolbarTest();
  assert.deepEqual(errors, []);
} finally {
  server.close();
  await rm(folder, { recursive: true, force: true });
}
