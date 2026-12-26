// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who a call comes from: one of Axiboard's pages, or anything else.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const paths = require('../testing/paths');
const { appPageEvent, pageUrl } = require('../testing/app-page-event');

const { isAppPage } = require(paths.file('src/main/ipc/app-page'));

test('every page of the app, in a window, whatever its address asks or marks', () => {
  assert.equal(isAppPage(appPageEvent()), true);
  assert.equal(isAppPage(appPageEvent({ url: `${pageUrl()}?projectWindow=p1&tab=git#top` })), true);
  assert.equal(isAppPage(appPageEvent({ url: pageUrl('notifications.html') })), true);
});

test('not a page inside a page, a webview, or one that has gone', () => {
  assert.equal(isAppPage(appPageEvent({ parent: { url: pageUrl(), parent: null } })), false, 'a frame');
  assert.equal(isAppPage(appPageEvent({ type: 'webview' })), false);
  assert.equal(isAppPage(appPageEvent({ frame: null })), false, 'the page has moved on');
});

test('not a page from elsewhere', () => {
  const beside = pathToFileURL(path.join(path.dirname(require(paths.file('src/main/app-paths')).page('index.html')), '..', 'index.html')).href;
  const under = pageUrl().replace('index.html', 'legacy/index.html');
  for (const url of ['https://example.com/index.html', 'about:blank', '', 'axiboard-preview://a/index.html', beside, under, pageUrl().replace('index.html', ''), 'file://server/index.html', pageUrl().replace('index.html', '%2e%2e%2findex.html')]) {
    assert.equal(isAppPage(appPageEvent({ url })), false, url);
  }
});

test('not a call without an event: a phone\'s, or the main process\'s own', () => {
  assert.equal(isAppPage(null), false);
});
