// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of stopped-session.test.js.

const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { page, withEarlier, stopped, settle } = require('./helpers/stopped-session-world');

const read = (name) => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');

test('a load that fails says so, keeps the messages and can be tried again', async () => {
  let fails = true;
  const p = page({ ...withEarlier, before: () => (fails ? { error: 'disk error' } : withEarlier.before()) });
  await p.context.selectSession(stopped());
  await p.context.loadEarlierMessages(10);
  assert.deepEqual(p.shown(), ['m31']);
  assert.equal(p.byId('stopped-error').textContent, 'disk error');
  fails = false;
  await p.context.loadEarlierMessages(10);
  assert.deepEqual(p.shown(), ['m29', 'm30', 'm31']);
  assert.equal(p.byId('stopped-error').textContent, '');
});

test('earlier messages that arrive after another session was chosen are dropped', async () => {
  let answer;
  const p = page({
    ...withEarlier,
    before: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });
  await p.context.selectSession(stopped());
  const loading = p.context.loadEarlierMessages(10);
  await p.context.selectSession(stopped({ sessionId: 's2' }));
  answer(withEarlier.before());
  await loading;
  assert.deepEqual(p.shown(), ['m31']);
  assert.equal(p.byId('load-earlier-btn').disabled, false, 'the session on screen can load its own');
});

test('a session without a transcript yet says it has no messages, not an error', async () => {
  const p = page({ tail: { error: 'Session not found in cache' } });
  await p.context.selectSession(stopped());
  assert.match(p.context.jsonlViewerBody.innerHTML, /No messages found/);
  assert.equal(p.byId('stopped-session').hidden, false, 'it can still be resumed');
});

// --- Resume, options, fork ---

test('Resume starts the session; with options, with those picked in the dialog', async () => {
  const p = page();
  await p.context.selectSession(stopped());
  p.byId('stopped-resume').fire('click');
  await settle();
  p.byId('stopped-options').fire('click');
  await settle();
  assert.deepEqual(
    p.did('open').map((call) => call.slice(1)),
    [
      ['s1', null],
      ['s1', { model: 'x' }],
    ],
  );
  assert.deepEqual(p.did('unarchive'), []);
});

test('Unarchive & resume takes it out of the archive first, without another question', async () => {
  const p = page();
  await p.context.selectSession(stopped({ archived: 1 }));
  p.byId('stopped-resume').fire('click');
  await settle();
  assert.deepEqual(
    p.calls.map((call) => call[0]).filter((name) => name === 'unarchive' || name === 'open'),
    ['unarchive', 'open'],
  );

  const failed = page({ unarchive: false });
  await failed.context.selectSession(stopped({ archived: 1 }));
  failed.byId('stopped-resume').fire('click');
  await settle();
  assert.deepEqual(failed.did('open'), [], 'still archived: not started');
});

test('a resume that fails says why, and Resume can be pressed again', async () => {
  const p = page({ openResult: { ok: false, error: 'project directory no longer exists: /demo' } });
  await p.context.selectSession(stopped());
  p.byId('stopped-resume').fire('click');
  assert.equal(p.byId('stopped-resume').disabled, true);
  await settle();
  assert.equal(p.byId('stopped-error').textContent, 'project directory no longer exists: /demo');
  assert.equal(p.byId('stopped-resume').disabled, false);
});

test('Fork shows only for a CLI that can fork', async () => {
  const p = page();
  await p.context.selectSession(stopped());
  assert.equal(p.byId('stopped-fork').hidden, false);
  p.byId('stopped-fork').fire('click');
  assert.deepEqual(p.did('fork'), [['fork', 's1']]);

  const cannot = page({ canFork: false });
  await cannot.context.selectSession(stopped({ runtime: 'opencode' }));
  assert.equal(cannot.byId('stopped-fork').hidden, true);
});

test('"View messages" still shows the whole conversation, without the Resume bar', async () => {
  const p = page(withEarlier);
  await p.context.selectSession(stopped());
  await p.context.showJsonlViewer(stopped({ sessionId: 's2' }));
  assert.deepEqual(p.did('all'), [['all', 's2']]);
  assert.deepEqual(p.shown(), ['all']);
  assert.equal(p.byId('stopped-session').hidden, true);
  // Its scrolling does not bring the other session's button back.
  p.context.jsonlViewerBody.scrollTop = 0;
  p.context.jsonlViewerBody.fire('scroll');
  assert.equal(p.byId('load-earlier').hidden, true);
});

// --- Coming back to it ---

test('the session shown this way is remembered until it runs again', async () => {
  const p = page();
  assert.equal(p.context.stoppedSessionShown('s1'), false);
  await p.context.selectSession(stopped());
  assert.equal(p.context.stoppedSessionShown('s1'), true);
  p.context.openSessions.set('s1', { closed: false });
  assert.equal(p.context.stoppedSessionShown('s1'), false);
  // Resumed, then ended: its terminal is what was last shown.
  p.byId('stopped-resume').fire('click');
  await settle();
  p.context.openSessions.set('s1', { closed: true });
  assert.equal(p.context.stoppedSessionShown('s1'), false);
});

// --- Where clicks go ---

test('rows, search results, notifications and the start go through selectSession', () => {
  // The Sessions list's row (sidebar.js until R21) is views/sidebar/sessions/SessionRow.tsx now (React).
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/sidebar/sessions/SessionRow.tsx'), 'utf8'), /onClick: \(\) => \{\s*env\.selectSession\(session\);\s*},/);
  // The session row (buildSessionRow) is views/projects/helpers.ts now.
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/projects/helpers.ts'), 'utf8'), /hideSessionHoverPreview\(id\);\s*env\.selectSession\(session\);\s*};/);
  // The search results' rows (bindProjectList) are views/projects/ProjectList.tsx now (React, D1).
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/projects/ProjectList.tsx'), 'utf8'), /onClick: \(\) => E\.selectSession\(found\),/);
  // The start and the notification click are app/shell/init.ts since R22a (they were in app.js); selectSession is the stopped
  // session panel's chain, imported (R23g), which a project window wraps to relay it to the main window.
  const app = fs.readFileSync(srcPaths.file('src/renderer/app/shell/init.ts'), 'utf8');
  assert.match(app, /import \{ selectSession } from '\.\.\/\.\.\/views\/stopped-session\/stopped-session';/);
  assert.match(app, /else void selectSession\(session\);\n\s+revealActiveSessionInSidebar\(\);/);
  assert.match(app, /onOpenSessionAlert\?\.\(\(sessionId\) => \{\n\s+const session = sessionMap\(\)\.get\(sessionId\);\n\s+if \(session\) void selectSession\(session\);/);
  // The buttons that say Resume still resume.
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/projects/menus-items.ts'), 'utf8'), /const \[latest] = sessions;[^]+label: 'Resume latest'[^\n]+openSession\(latest\)/);
  // The closed card's Resume is views/overview/closed.ts since R18b.
  for (const name of ['src/renderer/views/overview/closed.ts', 'src/renderer/views/tiles/tile-pane-life.ts']) assert.match(fs.readFileSync(srcPaths.file(name), 'utf8'), /\.then\(\(\) => (?:shell\.)?openSession\(session\)\)/); // the split panes call it through `shell` (R23: the page's openSession is replaced at run time)
});

test('the page loads what the panel needs before it', () => {
  // R23a took the helper scripts' tags off the page (its islands bundle publishes their globals, in their tags' order):
  // the page's scripts as the test harnesses still run them (testing/classic/pages.js).
  const html = require('../testing/classic/pages').withRemovedTags(read('index.html'), 'index');
  const scripts = [...html.matchAll(/<script src="([^"]+)"(?: data-r23a)?><\/script>/g)].map((match) => match[1]);
  const at = (name) => {
    assert.ok(scripts.includes(name), name);
    return scripts.indexOf(name);
  };
  // earlier-messages.js stays a script; the viewer and the panel come with the islands bundle, which runs first.
  // R22a: the app shell is in islands-index.js and boots at DOMContentLoaded, after every classic script: earlier-messages.js
  // is a tag of the page (so loaded by then), and the islands bundle comes before every classic script.
  assert.ok(at('earlier-messages.js') < scripts.length);
  assert.ok(at('islands-index.js') < at('earlier-messages.js'));
  for (const name of ['jsonl-viewer.js', 'stopped-session.js', 'message-search.js']) assert.ok(!scripts.includes(name), `${name} is in the islands bundle now`);
  const islands = fs.readFileSync(srcPaths.file('src/renderer/islands/index.tsx'), 'utf8');
  assert.match(islands, /installTranscript\(\);\s*}\);\nstep\('installStoppedSession', \(\) => \{\s*installStoppedSession\(\);\s*}\);/);
});
