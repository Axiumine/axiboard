// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who is told that Claude runs in Bypass mode, and until when (src/main/bypass-notice.ts). The notice never changes a mode.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { appPageEvent } = require('../testing/app-page-event');
const { bypassNoticeOf, registerBypassNotice } = require(paths.file('src/main/bypass-notice'));

const PAGE = appPageEvent();
const BYPASS = { permissionMode: 'bypassPermissions', appTheme: 'x' };

/** The calls of the page, over a store of the test, and every key that was written. */
function setUp(settings) {
  const store = new Map(Object.entries(settings));
  const handlers = {};
  const written = [];
  const setSetting = (key, value) => {
    written.push(key);
    store.set(key, value);
  };
  registerBypassNotice({ handle: (channel, fn) => (handlers[channel] = fn) }, { guardedEvent: (fn) => fn }, { getSetting: (key) => store.get(key) ?? null, setSetting });
  return { store, written, isDue: (event = PAGE) => handlers['get-bypass-notice'](event), end: (event = PAGE) => handlers['end-bypass-notice'](event) };
}

test('an install that has the bypass is told at every start until the user answers, and then never again', () => {
  const app = setUp({ global: BYPASS });
  assert.equal(app.isDue(), true);
  assert.equal(app.isDue(), true, 'a start with no answer changes nothing');
  assert.deepEqual(app.written, []);
  app.end();
  assert.equal(app.isDue(), false);
  assert.deepEqual(app.written, ['bypassNotice'], 'the settings are not written');
  assert.deepEqual(app.store.get('global'), BYPASS);
});

for (const [name, settings] of [
  ['another mode', { global: { permissionMode: 'auto' } }],
  ["Claude Code's own setting", { global: { permissionMode: null } }],
  ['no settings', {}],
]) {
  test(`who does not have the bypass is not told, nor after choosing it: ${name}`, () => {
    const app = setUp(settings);
    assert.equal(app.isDue(), false);
    app.store.set('global', BYPASS);
    assert.equal(app.isDue(), false);
    assert.deepEqual(app.written, ['bypassNotice']);
  });
}

test('a new install is not told of a bypass that it chose', () => {
  const app = setUp({ bypassNotice: 'done', global: BYPASS });
  assert.equal(app.isDue(), false);
  assert.deepEqual(app.written, []);
});

test('the bypass of a folder is a choice, as no install ever started with one', () => {
  assert.equal(setUp({ global: {}, 'project:/a': BYPASS }).isDue(), false);
});

test("only the app's own page asks and answers", () => {
  const app = setUp({ global: BYPASS });
  for (const event of [null, appPageEvent({ url: 'https://example.com/' }), appPageEvent({ type: 'webview' })]) {
    assert.equal(app.isDue(event), false);
    app.end(event);
  }
  assert.deepEqual(app.written, []);
  assert.equal(app.isDue(), true);
});

test('Axiboard Server, which is no page, asks and answers by the same rules', () => {
  const store = new Map([['global', BYPASS]]);
  const notice = bypassNoticeOf({ getSetting: (key) => store.get(key) ?? null, setSetting: (key, value) => store.set(key, value) });
  assert.equal(notice.isDue(), true);
  notice.keep();
  assert.equal(notice.isDue(), false);
  assert.equal(store.get('bypassNotice'), 'done');
});
