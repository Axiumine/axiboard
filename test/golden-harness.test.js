// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The golden harness (testing/golden): its pieces.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const golden = require('../testing/golden');

const missing = golden.missingDeps();
const skip = missing ? `${missing}: run npm install --no-save --ignore-scripts jsdom react react-dom` : false;

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golden-harness-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('normalizeHtml: sorted attributes, classes and styles; whitespace and comments', { skip }, () => {
  const a = golden.normalizeHtml(`
    <div  style="color: red;display:none ;" class="b a  b" id="x" data-react-owned="1">
      <!-- dropped -->
      Hello   <b>big</b>   world
      <input value="v"><br>
    </div>`);
  const b = golden.normalizeHtml('<div id="x" class="a b" style="display: none; color: red"> Hello <b>big</b> world <input value="v"><br></div>');
  assert.equal(a, b);
  assert.equal(a, ['<div class="a b" id="x" style="color: red; display: none">', '  Hello', '  <b>big</b>', '  world', '  <input value="v" @value="v">', '  <br>', '</div>'].join('\n'));
  assert.equal(golden.normalizeHtml('<p data-x="1" title="t">a</p>', { ignoreAttrs: ['data-x'], indent: 0 }), '<p title="t">a</p>');
  assert.equal(golden.normalizeHtml('<p><i class="s">x</i>y</p>', { skip: '.s', indent: 0 }), '<p>y</p>');
  assert.match(golden.normalizeHtml('<p data-react-owned="">x</p>', { ignoreReactOwned: false }), /data-react-owned/);
  assert.equal(golden.normalizeHtml('<p> a  b </p>', { whitespace: 'collapse' }), '<p>a b</p>');
  assert.equal(golden.normalizeHtml('<p class="">x</p><p style="">y</p>', { indent: 0 }), '<p>x</p><p>y</p>');
});

test('normalizeHtml: live form state and SVG attributes', { skip }, () => {
  const env = golden.createEnv({ html: '<body><select><option value="1">1</option><option value="2">2</option></select><input type="checkbox"><svg viewBox="0 0 1 1"></svg></body>' });
  env.document.querySelector('select').value = '2';
  env.document.querySelector('input').checked = true;
  assert.equal(golden.normalizeHtml(env.document.body, { inner: true, indent: 0 }), '<select @value="2"><option value="1">1</option><option value="2">2</option></select><input type="checkbox" @checked="true"><svg viewBox="0 0 1 1"></svg>');
  env.close();
});

test('createFakeApi: records calls, cans results, subscribes listeners', { skip }, async () => {
  const fake = golden.createFakeApi({
    results: { getSync: 7, getPromise: Promise.resolve('p'), compute: (a, b) => a + b },
  });
  const { api } = fake;
  assert.equal(api.getSync(), 7);
  assert.equal(await api.getPromise(), 'p');
  assert.equal(api.compute(2, 3), 5);
  assert.equal(await api.unknown({ a: 1, cb() {}, u: undefined }, [undefined, () => {}], new Map([[1, 2]])), undefined);
  const got = [];
  const off = api.onTerminalData((id, data) => got.push([id, data]));
  assert.equal(fake.emit('onTerminalData', 'pty1', 'hi'), 1);
  off();
  assert.equal(fake.emit('onTerminalData', 'pty1', 'again'), 0);
  assert.deepEqual(got, [['pty1', 'hi']]);
  assert.equal(api.then, undefined);
  const shown = [];
  api.licenseDocuments.onShow((doc) => shown.push(doc));
  assert.equal(fake.emit('licenseDocuments.onShow', 'NOTICE'), 1);
  assert.deepEqual(shown, ['NOTICE']);
  fake.setResult('licenseDocuments.list', ['MIT']);
  assert.deepEqual(api.licenseDocuments.list(), ['MIT']);
  assert.deepEqual(fake.take(), [
    { method: 'getSync', args: [] },
    { method: 'getPromise', args: [] },
    { method: 'compute', args: [2, 3] },
    { method: 'unknown', args: [{ a: 1, cb: '[fn]' }, ['[undefined]', '[fn]'], [[1, 2]]] },
    { method: 'onTerminalData', args: ['[fn]'] },
    { method: 'licenseDocuments.onShow', args: ['[fn]'] },
    { method: 'licenseDocuments.list', args: [] },
  ]);
  assert.equal(fake.calls.length, 0);
});

test('createEnv: deterministic time, random, storage, timers and stubs', { skip }, () => {
  const run = () => {
    const env = golden.createEnv({ localStorage: { k: 'v' } });
    const w = env.window;
    const order = [];
    w.setTimeout(() => order.push(['t50', w.Date.now()]), 50);
    const every = w.setInterval(() => order.push(['i20', w.Date.now()]), 20);
    w.requestAnimationFrame(() => order.push(['raf', w.Date.now()]));
    env.clock.tick(60);
    w.clearInterval(every);
    env.clock.tick(100);
    const out = {
      now: new w.Date().toISOString(),
      random: [w.Math.random(), w.Math.random()],
      order,
      storage: w.localStorage.getItem('k'),
      media: w.matchMedia('(min-width: 1px)').matches,
      ro: typeof new w.ResizeObserver(() => {}).observe,
      confirm: w.confirm('sure?'),
      dialogs: env.dialogs,
    };
    env.close();
    return out;
  };
  const a = run();
  assert.deepEqual(a, run());
  assert.equal(a.now, '2026-01-01T00:00:00.160Z');
  assert.deepEqual(
    a.order.map((o) => o[0]),
    ['raf', 'i20', 'i20', 't50', 'i20'],
  );
  assert.equal(a.storage, 'v');
  assert.deepEqual(a.dialogs, [{ type: 'confirm', message: 'sure?' }]);
});

test('loadLegacy: runs the tags in order, in one scope, honouring upTo, scripts and deny', { skip }, async (t) => {
  const root = tmpDir(t);
  fs.writeFileSync(
    path.join(root, 'page.html'),
    `<!doctype html><html><head>
    <script src="a.js"></script></head><body><div id="out"></div>
    <script src="../node_modules/@xterm/xterm/lib/xterm.js"></script>
    <script src="b.js"></script>
    <script>log('inline')</script>
    <script type="module" src="never.js"></script>
    <script src="c.js"></script></body></html>`,
  );
  fs.writeFileSync(path.join(root, 'a.js'), "const seen = []; function log(x) { seen.push(x); }\nlog('a');");
  fs.writeFileSync(path.join(root, 'b.js'), "log('b'); document.getElementById('out').textContent = seen.join(','); window.api.hello(1);");
  fs.writeFileSync(path.join(root, 'c.js'), "log('c'); document.addEventListener('DOMContentLoaded', () => log('ready'));");

  const all = await golden.loadLegacy({ root, page: 'page' });
  assert.deepEqual([...all.eval('seen')], ['a', 'b', 'inline', 'c', 'ready']);
  assert.deepEqual(all.skipped, ['../node_modules/@xterm/xterm/lib/xterm.js']);
  assert.equal(all.html('#out'), '<div id="out">a,b</div>');
  assert.deepEqual(all.snapshot('#out').calls, [{ method: 'hello', args: [1] }]);
  all.close();

  const prefix = await golden.loadLegacy({ root, page: 'page', upTo: 'b.js' });
  assert.deepEqual(prefix.loaded, ['a.js', 'b.js']);
  prefix.close();
  const subset = await golden.loadLegacy({ root, page: 'page.html', scripts: ['a.js', 'c.js'] });
  assert.deepEqual([...subset.eval('seen')], ['a', 'c', 'ready']);
  subset.close();
  await assert.rejects(golden.loadLegacy({ root, page: 'page', scripts: ['nope.js'] }), /nope\.js is not a script/);

  fs.writeFileSync(path.join(root, 'c.js'), "throw new Error('boom')");
  await assert.rejects(golden.loadLegacy({ root, page: 'page' }), /c\.js threw while loading: boom/);
  const collected = await golden.loadLegacy({ root, page: 'page', onScriptError: 'collect' });
  assert.equal(collected.errors.length, 1);
  collected.close();
});

/** A MessageChannel without OS ports: a message reaches port1.onmessage on a later turn. */
class PageMessageChannel {
  constructor() {
    const port1 = { onmessage: null, close() {} };
    this.port1 = port1;
    this.port2 = {
      postMessage: (data) => {
        setTimeout(() => {
          if (port1.onmessage) port1.onmessage({ data });
        }, 0);
      },
      close() {},
    };
  }
}

test('loadLegacy: the real pages load in jsdom (index with every classic script)', { skip }, async () => {
  // The terminal scripts are in the islands bundle now (src/renderer/terminal), which
  // loadLegacy does not run: their globals go in first, as islands-index.js puts them.
  const terminals = require('../testing/terminal-classic').terminalScript({ install: ['installTerminals'] });
  // R16's dialogs, schedules, project flows and New project dialog are islands too.
  const r16 = require('../testing/r16-islands-classic').r16IslandsScript();
  // So are the viewers (R4, src/renderer/views/viewer).
  const viewers = require('../testing/viewer-classic').viewerScript({ install: ['installViewer'] });
  // And the Plans tab, the message viewer and the stopped session panel (R15).
  const r15 = require('../testing/transcript-classic').transcriptScript({ install: ['installPlans', 'installTranscript', 'installStoppedSession'] });
  // So are the scripts R17 converted (tiles, grid, split, task runner: testing/renderer-classic.js).
  const converted = require('../testing/renderer-classic').convertedScript();
  // And the Projects view's state and helpers (R20a, src/renderer/views/projects).
  const projectHelpers = require('../testing/r20a-islands-classic').r20aIslandsScript();
  // And the project page (R20b, src/renderer/views/project-page): once projects-view.js and project-window.js are gone, the
  // islands bundle publishes what they declared; while they are on the page, they do.
  const { r20bInstallIslands } = require('../testing/r20b-islands-classic');
  // R21: the Sessions list's names (session-list.js, search-results.js, sidebar.js), which islands-index.js publishes.
  const sessions = require('../testing/r21-sessions-classic').r21IslandsScript();
  const env = await golden.loadLegacy({
    page: 'index',
    onScriptError: 'collect',
    // The page's MessageChannel (Electron has one, jsdom does not): react-dom/server, which the islands bundle carries,
    // makes one when it loads. A plain one here: Node's would keep the test process alive.
    beforeScripts: (page) => {
      page.window.MessageChannel ??= PageMessageChannel;
      // The projects list is not among these islands: the start stays on the tab it opens on, with no list to draw.
      page.window.localStorage.setItem('lastTab', 'terminals');
      page.window.eval(terminals);
      page.window.eval(r16);
      page.window.eval(viewers);
      page.window.eval(r15);
      page.window.eval(converted);
      page.window.eval(projectHelpers);
      r20bInstallIslands(page.window);
      page.window.eval(sessions);
    },
    results: { remoteAccessStatus: Promise.resolve({ clients: [] }), getProjects: Promise.resolve([]) },
  });
  // Every classic script left on the page loads without throwing. The count goes down as the
  // port moves scripts into the islands, so it is not a fixed number any more.
  assert.deepEqual(
    env.errors.map((e) => String(e.src || e.message || e)),
    [],
  );
  assert.ok(env.loaded.length > 0, 'no script ran');
  assert.ok(env.skipped.some((src) => src.includes('@xterm/xterm')));
  assert.ok(env.calls.length > 0);
  assert.equal(typeof env.window.escapeHtml, 'function');
  env.close();
});

test('expectGolden writes once, then compares; matchGolden never writes', { skip }, (t) => {
  const dir = tmpDir(t);
  const value = { html: '<p>\n  x\n</p>', calls: [{ method: 'm', args: [] }] };
  assert.equal(golden.expectGolden('g', value, { dir }).written, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'g.json'), 'utf8')).html, ['<p>', '  x', '</p>']);
  assert.equal(golden.expectGolden('g', value, { dir }).written, false);
  golden.matchGolden('g', value, { dir });
  assert.throws(() => golden.matchGolden('g', { ...value, html: '<p></p>' }, { dir }), /html differs/);
  assert.throws(() => golden.matchGolden('missing', value, { dir }), /missing/);
});

// The worked example (legacy donate-box.js against its React rewrite) became the real
// donation box: src/renderer/views/donate, tested against these goldens in donate.golden.test.tsx.
