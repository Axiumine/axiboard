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
const vm = require('node:vm');

const earlierMessages = require(srcPaths.file('public/earlier-messages'));
const { transcriptScript } = require('../testing/transcript-classic');

const read = name => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const settle = () => new Promise(resolve => setImmediate(resolve));
const ROW_PX = 100;

function element() {
  const listeners = {};
  return {
    style: {}, hidden: false, disabled: false, textContent: '', title: '',
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, setPointerCapture() {},
    addEventListener(name, fn) { (listeners[name] ||= []).push(fn); },
    fire(name, event = {}) {
      for (const fn of listeners[name] || []) fn({ button: 0, pointerId: 1, detail: 1, clientY: 0, preventDefault() {}, stopPropagation() {}, ...event });
    },
  };
}

/** The messages' scrolling body: each entry is ROW_PX tall. */
function scrollingBody() {
  let html = '';
  // The accessors themselves, which Object.assign would read instead.
  return Object.defineProperties(element(), Object.getOwnPropertyDescriptors({
    rows: [], scrollTop: 0,
    get scrollHeight() { return this.rows.length * ROW_PX; },
    get innerHTML() { return html; },
    set innerHTML(value) { html = value; this.rows = []; },
    appendChild(row) { this.rows.push(row); },
    querySelectorAll: () => [],
  }));
}

// The viewer and the panel are a large bundle (React with them). Evaluated in a
// new vm context for every page, under load the many evaluations meet a V8 GC
// crash (SIGSEGV in ClearStaleLeftTrimmedPointerVisitor during
// vm.runInContext, Node 24): the file died without a failing test. So the
// bundle is evaluated once, in one context, and each page puts its globals
// there and installs the modules again, which starts them over (their state
// reset, their globals published, the new document bound), as a new page does.
// A new page replaces the previous one: a test is done with a page before it makes another.
const INSTALL = ['installTranscript', 'installStoppedSession'];
let shared = null;

/** The context with this page's globals (the previous page's replaced). */
function sandbox(globals) {
  if (!shared) shared = vm.createContext({});
  // A getter the viewer defined on the previous page's window; the new page sets its own value.
  delete shared.jsonlSearch;
  Object.assign(shared, globals);
  shared.window = shared;
  return shared;
}

/** Load the modules into the context the first time, install them again after. */
function load(context) {
  if (context.__axTranscriptModules) vm.runInContext(INSTALL.map(name => `__axTranscriptModules.default.${name}();`).join('\n'), context);
  else vm.runInContext(transcriptScript({ install: INSTALL }), context);
}

/**
 * The page with the viewer. `live`: the sessions main says are running;
 * `open`: the terminals in this window ({ id: closed }). `calls` records what happened.
 */
function page({ live = [], open = {}, tail, before, openResult, unarchive = true, canFork = true } = {}) {
  const calls = [];
  const elements = new Map();
  const byId = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  const context = sandbox({
    console, Map, Set, Math, Promise, ...earlierMessages,
    document: { getElementById: byId, querySelectorAll: () => [], querySelector: selector => (selector.startsWith('#') ? byId(selector.slice(1)) : null), createElement: element, addEventListener() {} },
    activeSessionId: null, activePtyIds: new Set(), jsonlSearch: null,
    openSessions: new Map(Object.entries(open).map(([id, closed]) => [id, { closed }])),
    sessionMap: new Map(),
    placeholder: element(), terminalArea: element(), jsonlViewer: element(),
    jsonlViewerTitle: element(), jsonlViewerSessionId: element(), jsonlViewerBody: scrollingBody(),
    hideAllViewers() {},
    setActiveSession(id) { context.activeSessionId = id; },
    clearNotifications: id => calls.push(['read', id]),
    escapeHtml: text => text,
    cliCanFork: () => canFork,
    openSession: async (session, options) => { calls.push(['open', session.sessionId, options]); return openResult; },
    unarchiveSession: async session => { calls.push(['unarchive', session.sessionId]); if (unarchive) session.archived = 0; return unarchive; },
    showResumeSessionDialog: (session, resume) => { calls.push(['dialog', session.sessionId]); resume(session, { model: 'x' }); },
    forkSessionInPlace: session => calls.push(['fork', session.sessionId]),
  });
  context.api = {
    getActiveSessions: async () => { calls.push(['ask']); return live; },
    readSessionTail: async (id, count) => { calls.push(['tail', id, count]); return tail || { entries: ['m1'], before: 0, earlier: 0 }; },
    readSessionBefore: async (...args) => { calls.push(['before', ...args]); return before(...args); },
    readSessionJsonl: async id => { calls.push(['all', id]); return { entries: ['all'] }; },
  };
  // The message viewer and the panel (TypeScript): they publish their functions on the window, as the scripts did.
  load(context);
  // The viewer draws its entries with React; here the entries are small stand-ins (a row each, as the stub did for renderJsonlEntry).
  // (through the viewer's test seam, R23: it was looked up as the page global renderJsonlEntries)
  context.__axTranscriptModules.default.viewerSeams.renderEntries = entries => {
    context.jsonlViewerBody.innerHTML = '';
    let rendered = 0;
    for (const entry of entries) { context.jsonlViewerBody.appendChild({ text: entry }); rendered++; }
    if (rendered === 0) context.jsonlViewerBody.innerHTML = '<div class="plans-empty">No messages found in this session.</div>';
  };
  // Its one-line messages (loading, an error) are React too; here, text in the stand-in.
  context.__axTranscriptModules.default.viewerSeams.setBodyMessage = text => { context.jsonlViewerBody.innerHTML = `<div class="plans-empty">${text}</div>`; };
  const shown = () => context.jsonlViewerBody.rows.map(row => row.text);
  return { context, calls, byId, shown, did: name => calls.filter(call => call[0] === name).map(plain) };
}

const stopped = (extra = {}) => ({ sessionId: 's1', name: 'Login work', projectPath: '/demo', runtime: 'claude', ...extra });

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
  assert.deepEqual(p.did('open').map(call => call[1]), ['s1']);
  assert.deepEqual(p.did('ask'), []);
});

test('a session running without a terminal here (started from the phone, kept by herdr-core) opens it', async () => {
  const p = page({ live: ['s1'] });
  await p.context.selectSession(stopped());
  assert.deepEqual(p.did('open').map(call => call[1]), ['s1']);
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
  assert.deepEqual(p.did('open').map(call => call[1]), ['s1']);
});

test('of two clicks, the last one wins even when its answer comes first', async () => {
  const p = page({ open: { s2: false } });
  let answer;
  p.context.api.getActiveSessions = () => new Promise(resolve => { answer = resolve; });
  const first = p.context.selectSession(stopped());
  await p.context.selectSession(stopped({ sessionId: 's2' }));
  answer([]);
  await first;
  assert.deepEqual(p.did('open').map(call => call[1]), ['s2']);
  assert.deepEqual(p.did('tail'), []);
});

// --- Earlier messages ---

const withEarlier = { tail: { entries: ['m31'], before: 30, earlier: 25 }, before: () => ({ entries: ['m29', 'm30'], before: 28, earlier: 15 }) };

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
  const p = page({ ...withEarlier, before: () => new Promise(resolve => { answer = resolve; }) });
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
  assert.deepEqual(p.did('open').map(call => call.slice(1)), [['s1', null], ['s1', { model: 'x' }]]);
  assert.deepEqual(p.did('unarchive'), []);
});

test('Unarchive & resume takes it out of the archive first, without another question', async () => {
  const p = page();
  await p.context.selectSession(stopped({ archived: 1 }));
  p.byId('stopped-resume').fire('click');
  await settle();
  assert.deepEqual(p.calls.map(call => call[0]).filter(name => name === 'unarchive' || name === 'open'), ['unarchive', 'open']);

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
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/sidebar/sessions/SessionRow.tsx'), 'utf8'), /onClick: \(\) => \{ env\.selectSession\(session\); },/);
  // The session row (buildSessionRow) is views/projects/helpers.ts now.
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/projects/helpers.ts'), 'utf8'), /hideSessionHoverPreview\(id\); env\.selectSession\(session\); };/);
  // The search results' rows (bindProjectList) are views/projects/ProjectList.tsx now (React, D1).
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/projects/ProjectList.tsx'), 'utf8'), /onClick: \(\) => E\.selectSession\(found\),/);
  // The start and the notification click are app/shell/init.ts since R22a (they were in app.js); selectSession is the stopped
  // session panel's chain, imported (R23g), which a project window wraps to relay it to the main window.
  const app = fs.readFileSync(srcPaths.file('src/renderer/app/shell/init.ts'), 'utf8');
  assert.match(app, /import \{ selectSession } from '\.\.\/\.\.\/views\/stopped-session\/stopped-session';/);
  assert.match(app, /else void selectSession\(session\);\n\s+revealActiveSessionInSidebar\(\);/);
  assert.match(app, /onOpenSessionAlert\?\.\(\(sessionId\) => \{\n\s+const session = sessionMap\(\)\.get\(sessionId\);\n\s+if \(session\) void selectSession\(session\);/);
  // The buttons that say Resume still resume.
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/projects/menus-items.ts'), 'utf8'), /label: 'Resume latest'[^\n]+openSession\(sessions\[0]\)/);
  // The closed card's Resume is views/overview/closed.ts since R18b.
  for (const name of ['src/renderer/views/overview/closed.ts', 'tile-view.js']) assert.match(fs.readFileSync(srcPaths.file(name.includes('/') ? name : `public/${name}`), 'utf8'), /\.then\(\(\) => openSession(?:Now)?\(session\)\)/); // tile-view.ts calls it through its openSessionNow (R23: the page's openSession is replaced at run time)
});

test('a project window asks the main window to do it, which allows it', () => {
  // main.js's list, moved to app/project-windows.ts.
  const main = fs.readFileSync(srcPaths.file('src/main/app/project-windows.ts'), 'utf8');
  // The window's own list, once project-window.js, is views/project-page/project-window.ts (R20b), typed there.
  const listed = source => [.../PROJECT_WINDOW_RUN(?::[^=]+)? = [^;]+;/.exec(source)[0].matchAll(/'(\w+)'/g)].map(match => match[1]);
  assert.ok(listed(main).includes('selectSession'));
  assert.deepEqual(listed(fs.readFileSync(srcPaths.file('src/renderer/views/project-page/project-window.ts'), 'utf8')), listed(main));
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/app/shell/init.ts'), 'utf8'), /const run: unknown = Reflect\.get\(\{[^}]*\bselectSession\b[^}]*}, String\(name\)\)/);
});

test('the page loads what the panel needs before it', () => {
  // R23a took the helper scripts' tags off the page (its islands bundle publishes their globals, in their tags' order):
  // the page's scripts as the test harnesses still run them (testing/classic/pages.js).
  const html = require('../testing/classic/pages').withRemovedTags(read('index.html'), 'index');
  const scripts = [...html.matchAll(/<script src="([^"]+)"(?: data-r23a)?><\/script>/g)].map(match => match[1]);
  const at = name => { assert.ok(scripts.includes(name), name); return scripts.indexOf(name); };
  // earlier-messages.js stays a script; the viewer and the panel come with the islands bundle, which runs first.
  // R22a: the app shell is in islands-index.js and boots at DOMContentLoaded, after every classic script: earlier-messages.js
  // is a tag of the page (so loaded by then), and the islands bundle comes before every classic script.
  assert.ok(at('earlier-messages.js') < scripts.length);
  assert.ok(at('islands-index.js') < at('earlier-messages.js'));
  for (const name of ['jsonl-viewer.js', 'stopped-session.js', 'message-search.js']) assert.ok(!scripts.includes(name), `${name} is in the islands bundle now`);
  const islands = fs.readFileSync(srcPaths.file('src/renderer/islands/index.tsx'), 'utf8');
  assert.match(islands, /installTranscript\(\); }\);\nstep\('installStoppedSession', \(\) => \{ installStoppedSession\(\); }\);/);
});
