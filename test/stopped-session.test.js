// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a click on a session does (views/stopped-session, once public/stopped-session.js): a running one
// opens its terminal; one that is stopped or archived shows its messages, with
// Resume, and starts nothing. The page's elements are small stand-ins; how the
// panel looks is checked in the app.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { page, stopped, withEarlier, settle, ROW_PX, earlierMessages } = require('./helpers/stopped-session-world');

// --- What a click does ---

test('a click on a stopped session shows its last messages and starts nothing', async () => {
  const p = page({ tail: { entries: ['m1', 'm2'], before: 0, earlier: 0 } });
  await p.context.selectSession(stopped());
  assert.deepEqual(p.did('open'), []);
  assert.deepEqual(p.did('tail'), [['tail', 's1', 500]]);
  assert.deepEqual(p.shown(), ['m1', 'm2']);
  assert.equal(p.context.jsonlViewer.style.display, 'flex');
  assert.equal(p.byId('stopped-session').hidden, false);
  assert.deepEqual(p.did('read'), [['read', 's1']], 'seen, so no longer unread');
});

test('a session with its terminal open here opens without asking', async () => {
  const p = page({ open: { s1: false } });
  await p.context.selectSession(stopped());
  assert.deepEqual(
    p.did('open').map((call) => call[1]),
    ['s1'],
  );
  assert.deepEqual(p.did('ask'), []);
});

test('a session running without a terminal here (started from the phone, kept by herdr-core) opens it', async () => {
  const p = page({ live: ['s1'] });
  await p.context.selectSession(stopped());
  assert.deepEqual(
    p.did('open').map((call) => call[1]),
    ['s1'],
  );
});

test('a session that ended with its terminal still here is stopped', async () => {
  const p = page({ open: { s1: true } });
  await p.context.selectSession(stopped());
  assert.deepEqual(p.did('open'), []);
  assert.deepEqual(p.shown(), ['m1']);
});

test('an archived session shows its messages and stays archived', async () => {
  const p = page();
  const session = stopped({ archived: 1 });
  await p.context.selectSession(session);
  assert.deepEqual([p.did('open'), p.did('unarchive'), session.archived], [[], [], 1]);
  assert.deepEqual(p.shown(), ['m1']);
  assert.equal(p.byId('stopped-resume').textContent, 'Unarchive & resume');
  assert.equal(p.byId('stopped-state').textContent, 'Archived');
});

test('a plain terminal has no messages: it opens as before', async () => {
  const p = page();
  await p.context.selectSession(stopped({ type: 'terminal' }));
  assert.deepEqual(
    p.did('open').map((call) => call[1]),
    ['s1'],
  );
});

test('of two clicks, the last one wins even when its answer comes first', async () => {
  const p = page({ open: { s2: false } });
  let answer;
  p.context.api.getActiveSessions = () =>
    new Promise((resolve) => {
      answer = resolve;
    });
  const first = p.context.selectSession(stopped());
  await p.context.selectSession(stopped({ sessionId: 's2' }));
  answer([]);
  await first;
  assert.deepEqual(
    p.did('open').map((call) => call[1]),
    ['s2'],
  );
  assert.deepEqual(p.did('tail'), []);
});

test('the button shows at the top of the messages, when there are earlier ones', async () => {
  const p = page(withEarlier);
  await p.context.selectSession(stopped());
  const box = p.byId('load-earlier');
  assert.equal(box.hidden, false);
  assert.equal(p.byId('load-earlier-label').textContent, 'Load 10 earlier messages');
  p.context.jsonlViewerBody.scrollTop = 5000;
  p.context.jsonlViewerBody.fire('scroll');
  assert.equal(box.hidden, true);

  const none = page();
  await none.context.selectSession(stopped());
  assert.equal(none.byId('load-earlier').hidden, true);
});

test('a click loads 10 above the others, and what was on screen stays there', async () => {
  const p = page(withEarlier);
  await p.context.selectSession(stopped());
  p.context.jsonlViewerBody.scrollTop = 40;
  const button = p.byId('load-earlier-btn');
  button.fire('pointerdown', { clientY: 500 });
  button.fire('pointerup', { clientY: 500 });
  await settle();
  assert.deepEqual(p.did('before'), [['before', 's1', 30, 10]]);
  assert.deepEqual(p.shown(), ['m29', 'm30', 'm31']);
  assert.equal(p.context.jsonlViewerBody.scrollTop, 40 + 2 * ROW_PX);
  // The next one goes on from there.
  button.fire('pointerdown', { clientY: 500 });
  button.fire('pointerup', { clientY: 500 });
  await settle();
  assert.deepEqual(p.did('before')[1], ['before', 's1', 28, 10]);
});

test('slid up, the number follows the pointer and the one it is let go on is loaded', async () => {
  const p = page(withEarlier);
  await p.context.selectSession(stopped());
  const button = p.byId('load-earlier-btn');
  const bubble = p.byId('load-earlier-bubble');
  button.fire('pointerdown', { clientY: 500 });
  assert.deepEqual([bubble.hidden, bubble.textContent], [false, '10']);
  button.fire('pointermove', { clientY: 500 - earlierMessages.EARLIER_STEP_PX });
  assert.deepEqual([bubble.textContent, bubble.style.transform], ['20', `translate(-50%, ${-earlierMessages.EARLIER_STEP_PX}px)`]);
  // 25 are left: the last choice is all of them.
  button.fire('pointermove', { clientY: 100 });
  assert.equal(bubble.textContent, '25');
  assert.deepEqual(p.did('before'), [], 'stopping on a number loads nothing until it is let go');
  button.fire('pointerup', { clientY: 100 });
  assert.equal(bubble.hidden, true);
  await settle();
  assert.deepEqual(p.did('before'), [['before', 's1', 30, 25]]);
});

test('let go below the button, or cancelled, it loads nothing', async () => {
  const p = page(withEarlier);
  await p.context.selectSession(stopped());
  const button = p.byId('load-earlier-btn');
  button.fire('pointerdown', { clientY: 500 });
  button.fire('pointerup', { clientY: 500 + earlierMessages.EARLIER_CANCEL_PX });
  button.fire('pointerdown', { clientY: 500 });
  button.fire('keydown', { key: 'Escape' });
  button.fire('pointerup', { clientY: 400 });
  button.fire('pointerdown', { clientY: 500 });
  button.fire('pointercancel');
  button.fire('pointerup', { clientY: 400 });
  await settle();
  assert.deepEqual(p.did('before'), []);
});

test('from the keyboard, the arrows change the number and Enter loads it, once', async () => {
  const p = page(withEarlier);
  await p.context.selectSession(stopped());
  const button = p.byId('load-earlier-btn');
  button.fire('keydown', { key: 'ArrowUp' });
  assert.equal(p.byId('load-earlier-label').textContent, 'Load 20 earlier messages');
  button.fire('keydown', { key: 'ArrowUp' });
  button.fire('keydown', { key: 'ArrowUp' });
  assert.equal(p.byId('load-earlier-label').textContent, 'Load 25 earlier messages');
  button.fire('keydown', { key: 'ArrowDown' });
  // A key's click has no detail; the pointer's own click is not a second load.
  button.fire('click', { detail: 1 });
  button.fire('click', { detail: 0 });
  await settle();
  assert.deepEqual(p.did('before'), [['before', 's1', 30, 20]]);
});

test('a project window asks the main window to do it, which allows it', () => {
  // main.js's list, moved to app/project-windows.ts.
  const main = fs.readFileSync(srcPaths.file('src/main/app/project-windows.ts'), 'utf8');
  // The window's own list, once project-window.js, is views/project-page/project-window.ts (R20b), typed there.
  const listed = (source) => [.../PROJECT_WINDOW_RUN(?: |:[^=]+ )= [^;]+;/.exec(source)[0].matchAll(/'(\w+)'/g)].map((match) => match[1]);
  assert.ok(listed(main).includes('selectSession'));
  assert.deepEqual(listed(fs.readFileSync(srcPaths.file('src/renderer/views/project-page/project-window.ts'), 'utf8')), listed(main));
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/app/shell/init.ts'), 'utf8'), /const run: unknown = Reflect\.get\(\s*\{[^;]*\bselectSession,[^;]*},\s*String\(name\),?\s*\)/);
});
