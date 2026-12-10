// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The session window (session-window.js; later views/session-window): the page
// of ?sessionWindow=<id>, the replies held while a reattach replays (every
// window), the re-keys kept in localStorage, the stale layouts, the relays of
// starts to the main window, the adoption of a session main moved here, and
// leaving. Driven through the page's globals, DOM events and the fake window.api's
// listeners (session-window-page.js), so the same scenarios run before and after
// the conversion (test/session-window-golden.test.js).
// Goldens: testing/golden/r19/__goldens__/session-window-*.json.
//
// What a module has to keep (found by reading the legacy file):
// 1. SESSION_WINDOW is { sessionId } from location.search's `sessionWindow`
//    (a non-empty value), else null; with it, body gets the class `session-window`.
//    It, REPLAY_HOLD_MS (15000), replayExpected, sessionWindowQuiet and
//    sessionWindowRelays are bare-name page globals (the tests read them).
// 2. LISTENERS, in this order at load: onTerminalReplayed (every window), then
//    only with SESSION_WINDOW: a DOMContentLoaded listener (once), onMoveSessionToWindow,
//    onSessionOwnerChanged, onProcessExited. A main or project window registers
//    just the first. On DOMContentLoaded: launchNewSession = launchFromSessionWindow,
//    openRawTerminalSession wrapped around the page's, showSession wrapped
//    (swallows ids in sessionWindowQuiet), navigateSession = a no-op.
// 3. startSessionWindow: tileState.scope = 'window:<id>' and the stale-layout
//    drop only when tileState exists; chrome before the session is looked up;
//    sessionToOpen's order: sessionMap, persistedTerminalSessions, then
//    getSessionStates (an exited one is ignored; a failure is a console.warn).
// 4. installSessionWindowChrome: the pin button (type button, id session-window-pin,
//    class tool-window-btn) is the LAST child of #terminal-header-controls, handed to
//    setupWindowPin; document.title follows #terminal-header-name (trimmed, else
//    'Session') through a MutationObserver on the name and the id elements (childList,
//    characterData, subtree) and visibilitychange; each follow calls
//    setSessionWindowViewing(hidden ? null : activeSessionId || null).
// 5. Replay: holdTerminalReplies sets replaying, re-arms the REPLAY_HOLD_MS timer and
//    mutes (options.disableStdin = replaying || shadow; a throw is a console.warn);
//    release clears the timer (replayTimer = 0). onTerminalReplayed: only while
//    replaying: flushTerminalBuffer(id) then terminal.write('', release).
// 6. Relays: sessionWindowRun(name, args) with the pending relay in
//    sessionWindowRelays, a 20 s timer, refusal and error warnings; an adoption
//    finds its relay by id (the moved id or its current one), else the oldest with no id.
// 7. adoptMovedSession adds the id to replayExpected and sessionWindowQuiet
//    around openSession (also when it throws), then settles the relay with the id
//    or null, else places a split beside the active session (placeTileSplit).
const { loadSessionWindowPage } = require('./session-window-page');
const { runPage, legacyExists, GOLDENS } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacySessionWindow = () => legacyExists('session-window.js');

/** @type {Record<string, (golden: any) => Promise<object>>} */
const SCENARIOS = {};

/** @param {any} golden @param {any} opts @param {(page: any, add: any) => Promise<void>} body */
const run = (golden, opts, body) => runPage(golden, loadSessionWindowPage(golden, opts), body);
/** A session window for S1. @param {any} golden @param {any} opts @param {(page: any, add: any) => Promise<void>} body */
const runWindow = (golden, opts, body) => run(golden, { window: 'session', sessionId: 'S1', ...opts }, body);

/** Several pages in one scenario: each `[label, opts, body]` runs on a page of its own; the steps carry the label. */
async function runEach(/** @type {any} */ golden, /** @type {Array<[string, any, (page: any, add: any) => Promise<void>]>} */ list) {
  /** @type {object[]} */
  const steps = [];
  for (const [label, opts, body] of list) {
    const out = /** @type {{ steps: any[] }} */ (await run(golden, opts, body));
    for (const step of out.steps) steps.push({ ...step, step: `${label}: ${step.step}` });
  }
  return { steps };
}

const FUNCTIONS = [
  'beginTerminalReplay', 'endTerminalReplay', 'onTerminalReplayed', 'holdTerminalReplies', 'releaseTerminalReplies', 'muteTerminalInput',
  'readSessionRekeys', 'rememberSessionRekey', 'currentSessionId', 'dropStaleWindowLayouts', 'sessionToOpen', 'startSessionWindow',
  'installSessionWindowChrome', 'relayToMainWindow', 'launchFromSessionWindow', 'terminalFromSessionWindow', 'adoptMovedSession', 'leaveSessionWindow',
];
const typesOf = (/** @type {any} */ w) => FUNCTIONS.map(name => `${name}: ${w.eval(`typeof ${name}`)}`);

const PROJECT = { projectPath: '/demo/app', name: 'App' };
const NEW_STATE = { sessionId: 'N1', projectPath: '/demo/app', projectId: 'p1', trackId: 't1', runtime: 'codex' };

// ---- Windows: what each kind of window gets ----

SCENARIOS['main-window'] = golden => run(golden, { keepLoad: true }, async (p, add) => {
  const { w } = p;
  add('loaded in a main window: no SESSION_WINDOW, no body class, the replay end is the only listener, nothing replaced', {
    listeners: p.listeners(), untouched: p.untouched(), types: typesOf(w), holdMs: w.eval('REPLAY_HOLD_MS'), heard: await p.env.emit('onMoveSessionToWindow', 'S2'),
  });
  p.makeEntry('S1');
  w.activePtyIds.add('S1');
  w.beginTerminalReplay(p.w.openSessions.get('S1'));
  add('the replay hold works in every window', { heard: await p.env.emit('onTerminalReplayed', 'S1') });
  w.openSessions.delete('S1');
  add('a process exit and an owner change are not heard here', { exited: await p.env.emit('onProcessExited', 'S1'), owner: await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false) });
});

SCENARIOS['project-window'] = golden => run(golden, { window: 'project', keepLoad: true }, async (p, add) => {
  add('loaded in a project window: SESSION_WINDOW is null, only the replay end is listened to', { listeners: p.listeners(), untouched: p.untouched(), project: p.w.eval('PROJECT_WINDOW') });
});

SCENARIOS['empty-session-id'] = golden => run(golden, { url: 'http://localhost/index.html?sessionWindow=', keepLoad: true }, async (p, add) => {
  add('?sessionWindow= with no id is not a session window', { listeners: p.listeners(), untouched: p.untouched() });
});

SCENARIOS['load-session-window'] = golden => runWindow(golden, { keepLoad: true, sessionId: 'S1-0000/a b' }, async (p, add) => {
  const { w } = p;
  add('loaded as a session window: SESSION_WINDOW from the address (decoded), body.session-window, four listeners in order, the page functions replaced on DOMContentLoaded', {
    listeners: p.listeners(), untouched: p.untouched(), types: typesOf(w), holdMs: w.eval('REPLAY_HOLD_MS'),
  });
  add('navigateSession is a no-op, showSession passes its id on', { nav: w.navigateSession('x'), shown: w.showSession('S9') });
});

// ---- Boot: startSessionWindow ----

SCENARIOS['boot-known-session'] = golden => runWindow(golden, {
  layouts: [
    { id: 'l1', scope: 'window:S1', tree: { session: 'S1' } },
    { id: 'l2', scope: 'window:S2', tree: { session: 'S2' } },
    { id: 'l3', scope: 'main', tree: { session: 'S3' } },
  ],
}, async (p, add) => {
  p.know('S1', { name: 'Fix the build' });
  const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
  add('the window opens its own session: scope window:S1, its own stale layout dropped (not S2, not main), the pin, the title and what it views', { outcome: p.outcome(box) });
});

SCENARIOS['boot-layouts-kept-on-reload'] = golden => runWindow(golden, {
  sessionStorage: { 'sessionWindowLayouts.checked': '1' },
  layouts: [{ id: 'l1', scope: 'window:S1', tree: { session: 'S1' } }],
}, async (p, add) => {
  p.know('S1');
  const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
  add('a reload keeps the layouts (sessionStorage says they were checked)', { outcome: p.outcome(box) });
});

SCENARIOS['boot-without-tiles'] = golden => runWindow(golden, { without: ['tileState', 'tileStore'] }, async (p, add) => {
  p.know('S1');
  const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
  add('with no tile state: no scope, nothing dropped (the check is not marked either)', { outcome: p.outcome(box) });
});

SCENARIOS['boot-persisted-terminal'] = golden => runWindow(golden, { sessionId: 'T1' }, async (p, add) => {
  p.config.persisted = [{ sessionId: 'T1', type: 'terminal', projectPath: '/demo/app', name: 'Shell' }];
  const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
  add('a terminal saved here is opened from the saved list (main is not asked)', { outcome: p.outcome(box), known: [...p.w.sessionMap.keys()] });
});

SCENARIOS['boot-from-main-states'] = golden => runEach(golden, [
  ['agent session', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.config.states = [{ sessionId: 'S0', exited: false }, { sessionId: 'S1', projectPath: '/demo/app', projectId: 'p1', trackId: 't9', runtime: 'codex' }];
    const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('a session only main knows is made from its state', { outcome: p.outcome(box), session: JSON.parse(JSON.stringify(p.w.sessionMap.get('S1') || null)) });
  }],
  ['terminal', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.config.states = [{ sessionId: 'S1', type: 'terminal', projectPath: '/demo/app' }];
    const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('a terminal state: summary Terminal, type terminal, no runtime', { outcome: p.outcome(box), session: JSON.parse(JSON.stringify(p.w.sessionMap.get('S1') || null)) });
  }],
  ['plain state', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.config.states = [{ sessionId: 'S1', projectPath: '/demo/app' }];
    const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('no runtime and no ids: claude, null ids', { outcome: p.outcome(box), session: JSON.parse(JSON.stringify(p.w.sessionMap.get('S1') || null)) });
  }],
]);

SCENARIOS['boot-nothing-to-open'] = golden => runEach(golden, [
  ['no states', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('nothing runs: a warning and the window closes', { outcome: p.outcome(box) });
  }],
  ['exited', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.config.states = [{ sessionId: 'S1', exited: true, projectPath: '/demo/app' }];
    const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('an exited session is not opened', { outcome: p.outcome(box) });
  }],
  ['null states', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.config.states = /** @type {any} */ (null);
    const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('a null answer is no state', { outcome: p.outcome(box) });
  }],
  ['states fail', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.config.statesCall = () => Promise.reject(new Error('main is gone'));
    const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('a failure to ask says so, then closes', { outcome: p.outcome(box) });
  }],
]);

SCENARIOS['boot-rekeyed-id'] = golden => runWindow(golden, {
  localStorage: { 'sessionRekeys.v1': JSON.stringify([['S1', 'S2'], ['S2', 'S3']]) },
}, async (p, add) => {
  p.know('S3', { name: 'Third' });
  const box = await p.start((/** @type {any} */ w) => w.startSessionWindow());
  add('the id changed twice before the window heard: it opens the session under S3', { outcome: p.outcome(box) });
});

SCENARIOS['current-session-id'] = golden => run(golden, {
  localStorage: { 'sessionRekeys.v1': JSON.stringify([['a', 'b'], ['b', 'c'], ['x', 'y'], ['y', 'x']]) },
}, async (p, add) => {
  const { w } = p;
  const ids = ['a', 'b', 'c', 'x', 'q'].map(id => [id, w.currentSessionId(id)]);
  add('through the kept changes, hop by hop; a loop stops after 8 hops', { ids, loop: w.currentSessionId('y') });
  p.config.tileRekeys = { s: 'a' };
  add('this page\'s own change (tileCurrentId) comes first', { ids: [['s', w.currentSessionId('s')]] });
  w.tileCurrentId = (/** @type {string} */ id) => id; // R23: no re-key is what its absence gave
  add('without tileCurrentId the kept changes alone', { ids: [['s', w.currentSessionId('s')], ['a', w.currentSessionId('a')]] });
  const chain = Array.from({ length: 12 }, (_, i) => [`k${i}`, `k${i + 1}`]);
  p.env.localStorage.setItem('sessionRekeys.v1', JSON.stringify(chain));
  add('a chain of 12 stops after 8 hops', { id: w.currentSessionId('k0') });
});

// ---- The chrome: pin, title, what the window views ----

SCENARIOS['title-and-viewing'] = golden => runWindow(golden, {}, async (p, add) => {
  const { w, doc } = p;
  p.know('S1', { name: 'Fix the build' });
  await p.start((/** @type {any} */ ww) => ww.startSessionWindow());
  const name = doc.getElementById('terminal-header-name');
  const idEl = doc.getElementById('terminal-header-id');
  add('after the boot: the title is the header\'s name, the session on screen counts as seen', {});
  name.textContent = '   Renamed session   ';
  await p.env.settle();
  add('the header\'s name changes: the title is trimmed', {});
  name.textContent = '';
  await p.env.settle();
  add('an empty name: Session', {});
  name.firstChild?.remove();
  name.appendChild(doc.createTextNode('Typed'));
  name.firstChild.data = 'Typed again';
  await p.env.settle();
  add('a text change inside the name (characterData) is followed too', {});
  idEl.textContent = 'S1-changed';
  await p.env.settle();
  add('the id element is watched as well: the same title, told again', {});
  await p.setHidden(true);
  add('hidden: nothing is viewed', {});
  await p.setHidden(false);
  add('shown again: the active session', {});
  w.activeSessionId = null;
  await p.setHidden(false);
  add('shown with no active session: null', {});
});

SCENARIOS['pin'] = golden => runEach(golden, [
  ['normal', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.know('S1');
    await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('the pin is the last control, handed to setupWindowPin', {}, '#terminal-header-controls');
  }],
  ['no setupWindowPin', { window: 'session', sessionId: 'S1', without: ['setupWindowPin'] }, async (p, add) => {
    p.know('S1');
    await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('without setupWindowPin there is no pin button', {}, '#terminal-header-controls');
  }],
  ['no controls', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.know('S1');
    p.doc.getElementById('terminal-header-controls').remove();
    await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('without #terminal-header-controls there is no pin button either', {}, '#terminal-header');
  }],
  ['no header', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.know('S1');
    p.doc.getElementById('terminal-header-name').remove();
    p.doc.getElementById('terminal-header-id').remove();
    await p.start((/** @type {any} */ w) => w.startSessionWindow());
    add('without the name and id elements the title is Session and nothing is observed', {}, '#terminal-header');
  }],
]);

// ---- Replies held while a reattach replays ----

SCENARIOS['replay-begin'] = golden => run(golden, {}, async (p, add) => {
  const { w } = p;
  for (const id of ['S1', 'S2', 'S3']) p.makeEntry(id);
  w.activePtyIds.add('S1');
  const entry = (/** @type {string} */ id) => w.openSessions.get(id);
  w.beginTerminalReplay(entry('S1'));
  w.beginTerminalReplay(entry('S2'));
  add('a live session is held (mute, 15 s timer); one that is not live answers', {});
  w.eval("replayExpected.add('S3')");
  p.env.clock.tick(5000);
  w.beginTerminalReplay(entry('S3'));
  add('an id about to be reattached is held though activePtyIds does not know it', {});
  w.beginTerminalReplay(null);
  w.beginTerminalReplay({});
  w.beginTerminalReplay({ session: {} });
  add('no entry, or no session id: ignored', {});
  p.env.clock.tick(9999);
  add('14999 ms after S1: still held', {});
  p.env.clock.tick(1);
  add('15000 ms: S1 is released by its timer, S3 (5 s younger) is not', {});
  p.env.clock.tick(5000);
  add('S3 is released 15 s after its own start', {});
});

SCENARIOS['replay-end'] = golden => run(golden, {}, async (p, add) => {
  const { w } = p;
  for (const id of ['S1', 'S2', 'S3', 'S4', 'S5']) { p.makeEntry(id); w.activePtyIds.add(id); w.beginTerminalReplay(w.openSessions.get(id)); }
  w.endTerminalReplay(w.openSessions.get('S1'), { ok: true, reattached: true });
  add('reattached: the replay is still coming, the terminal stays mute', {});
  w.endTerminalReplay(w.openSessions.get('S2'), { ok: true, reattached: false });
  add('started instead of reattached: answers at once', {});
  w.endTerminalReplay(w.openSessions.get('S3'), { ok: true });
  add('no reattached flag: answers at once', {});
  w.endTerminalReplay(w.openSessions.get('S4'), undefined);
  w.endTerminalReplay(w.openSessions.get('S5'), null);
  add('no result: answers at once', {});
  w.endTerminalReplay(undefined, { ok: true });
  w.endTerminalReplay(w.openSessions.get('S2'), { ok: true });
  add('no entry, or not replaying: nothing', {});
});

SCENARIOS['replay-replayed'] = golden => run(golden, {}, async (p, add) => {
  const { w } = p;
  p.makeEntry('S1');
  p.makeEntry('S2');
  w.activePtyIds.add('S1');
  w.beginTerminalReplay(w.openSessions.get('S1'));
  w.endTerminalReplay(w.openSessions.get('S1'), { ok: true, reattached: true });
  add('S1 is holding', {});
  const heard = await p.env.emit('onTerminalReplayed', 'S2');
  add('a replay this window did not wait for (S2, or an unknown id) holds nothing and writes nothing', { heard, unknown: await p.env.emit('onTerminalReplayed', 'ZZ') });
  await p.env.emit('onTerminalReplayed', 'S1');
  add('the whole replay came: the buffer is flushed, an empty write is queued, the terminal is still mute until xterm reads it', {});
  w.openSessions.get('S1').terminal.parse();
  add('xterm read it: the terminal answers again, the timer is gone', {});
  await p.env.emit('onTerminalReplayed', 'S1');
  add('a second end changes nothing', {});
});

SCENARIOS['replay-hold-timeout'] = golden => run(golden, {}, async (p, add) => {
  const { w } = p;
  const entry = p.makeEntry('S1');
  w.holdTerminalReplies(entry);
  p.env.clock.tick(10000);
  w.holdTerminalReplies(entry);
  add('holding again re-arms the timer (one timer)', {});
  p.env.clock.tick(14999);
  add('14999 ms after the second hold: held', {});
  p.env.clock.tick(1);
  add('15000 ms: released with no replay end', {});
  w.holdTerminalReplies(entry);
  w.releaseTerminalReplies(entry);
  add('released by hand: the timer is cleared', {});
  w.releaseTerminalReplies(entry);
  add('releasing twice is harmless', {});
});

SCENARIOS['replay-shadow-mute'] = golden => run(golden, {}, async (p, add) => {
  const { w } = p;
  const entry = p.makeEntry('S1');
  w.activePtyIds.add('S1');
  entry.shadow = true;
  w.muteTerminalInput(entry);
  add('a shadow answers nothing', {});
  w.beginTerminalReplay(entry);
  w.endTerminalReplay(entry, { ok: true, reattached: true });
  await p.env.emit('onTerminalReplayed', 'S1');
  entry.terminal.parse();
  add('the replay ended, the session is still elsewhere: mute', {});
  entry.shadow = false;
  w.muteTerminalInput(entry);
  add('no longer a shadow: answers', {});
  Object.defineProperty(entry.terminal, 'options', { get() { throw new Error('terminal disposed'); } });
  w.beginTerminalReplay(entry);
  add('a terminal whose options cannot be set says so', {});
});

// ---- Re-keys and layouts ----

SCENARIOS['rekeys-storage'] = golden => run(golden, {}, async (p, add) => {
  const { w, env } = p;
  add('nothing stored: none read', { read: w.readSessionRekeys() });
  for (const [a, b] of [[1, 'x'], ['a', ''], ['', 'b'], ['a', 'a'], [null, 'x'], ['a', undefined]]) w.rememberSessionRekey(a, b);
  add('bad input and an unchanged id are not kept', { read: w.readSessionRekeys() });
  w.rememberSessionRekey('a', 'b');
  w.rememberSessionRekey('c', 'd');
  w.rememberSessionRekey('a', 'e');
  add('a new change of the same old id replaces its pair and goes last', { read: w.readSessionRekeys() });
  env.localStorage.setItem('sessionRekeys.v1', '{not json');
  add('unreadable JSON reads as none', { read: w.readSessionRekeys() });
  w.rememberSessionRekey('f', 'g');
  add('and is overwritten by the next change', { read: w.readSessionRekeys() });
  env.localStorage.setItem('sessionRekeys.v1', '{"a":1}');
  add('JSON that is not a list reads as none', { read: w.readSessionRekeys() });
  env.localStorage.setItem('sessionRekeys.v1', JSON.stringify([['a', 'b'], ['c'], [1, 2], 'x', ['d', 'e', 'f'], null]));
  add('only the pairs of two or more strings are read', { read: w.readSessionRekeys() });
  env.localStorage.removeItem('sessionRekeys.v1');
  for (let i = 0; i < 25; i++) w.rememberSessionRekey(`old${i}`, `new${i}`);
  add('at most the last 20 are kept', { count: w.readSessionRekeys().length, first: w.readSessionRekeys()[0], last: w.readSessionRekeys().at(-1) });
  const set = env.localStorage.setItem;
  env.localStorage.setItem = () => { throw new Error('quota'); };
  w.rememberSessionRekey('z', 'y');
  env.localStorage.setItem = set;
  add('a storage that refuses is not an error', { count: w.readSessionRekeys().length, last: w.readSessionRekeys().at(-1) });
});

SCENARIOS['stale-layouts'] = golden => runEach(golden, [
  ['main window', {
    layouts: [
      { id: 'l1', scope: 'window:S1', tree: { session: 'S1' } }, { id: 'l2', scope: 'main', tree: { session: 'S2' } }, { id: 'l3', scope: 'window:S7', tree: { session: 'S7' } },
    ],
  }, async (p, add) => {
    const { w } = p;
    w.dropStaleWindowLayouts((/** @type {string} */ scope) => scope.startsWith('window:'));
    add('the first call drops the layouts whose scope is stale and marks the page', {});
    p.config.layouts.push({ id: 'l4', scope: 'window:S9', tree: { session: 'S9' } });
    w.dropStaleWindowLayouts((/** @type {string} */ scope) => scope.startsWith('window:'));
    add('the second call does nothing', {});
  }],
  ['no store', { without: ['tileStore'] }, async (p, add) => {
    p.w.dropStaleWindowLayouts(() => true);
    add('with no tileStore: marked, nothing dropped', {});
  }],
]);

// ---- Relays: starts the main window makes ----

/** The state main sends of a session it started. @param {any} p @param {any} [state] */
const mainKnows = (p, state = NEW_STATE) => { p.config.states = [state]; };

SCENARIOS['launch-focus'] = golden => runWindow(golden, {}, async (p, add) => {
  p.know('S1');
  mainKnows(p);
  p.w.activeSessionId = 'S1';
  const box = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, { model: 'sonnet' }, { focus: true, label: 'x' }));
  add('asked of the main window (focus forced false, other options kept); the start waits', { launch: p.outcome(box) });
  await p.env.emit('onMoveSessionToWindow', 'N1');
  add('main handed the session over: adopted (quiet), its replies held; then shown here', { launch: p.outcome(box) });
  await p.env.emit('onTerminalReplayed', 'N1');
  p.w.openSessions.get('N1').terminal.parse();
  add('the replay ends', {});
});

SCENARIOS['launch-no-focus'] = golden => runWindow(golden, {}, async (p, add) => {
  p.know('S1');
  mainKnows(p);
  p.w.activeSessionId = 'S1';
  const box = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, undefined, { focus: false }));
  add('no session options: null; focus false', { launch: p.outcome(box) });
  await p.env.emit('onMoveSessionToWindow', 'N1');
  add('adopted, not shown', { launch: p.outcome(box) });
  const second = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT));
  add('no options at all: focus true by default', { launch: p.outcome(second) });
});

SCENARIOS['launch-two-in-order'] = golden => runWindow(golden, {}, async (p, add) => {
  p.know('S1');
  p.config.states = [{ ...NEW_STATE, sessionId: 'N1' }, { ...NEW_STATE, sessionId: 'N2' }];
  const first = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, null, { focus: false }));
  const second = await p.start((/** @type {any} */ w) => w.launchNewSession({ projectPath: '/demo/two' }, null, { focus: false }));
  add('two starts wait', { first: p.outcome(first), second: p.outcome(second) });
  await p.env.emit('onMoveSessionToWindow', 'N1');
  add('the first session handed over settles the oldest relay', { first: p.outcome(first), second: p.outcome(second) });
  await p.env.emit('onMoveSessionToWindow', 'N2');
  add('the second settles the other', { first: p.outcome(first), second: p.outcome(second) });
});

SCENARIOS['launch-refused'] = golden => runWindow(golden, {}, async (p, add) => {
  p.config.run = () => Promise.resolve(false);
  const box = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, null, {}));
  add('main refuses: a warning, the start ends with nothing', { launch: p.outcome(box) });
});

SCENARIOS['launch-error'] = golden => runWindow(golden, {}, async (p, add) => {
  p.config.run = () => Promise.reject(new Error('ipc down'));
  const box = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, null, {}));
  add('asking fails: a warning, the start ends with nothing', { launch: p.outcome(box) });
  p.config.run = () => { throw new Error('sync failure'); };
  const second = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, null, {}));
  add('a call that throws is the same', { launch: p.outcome(second) });
});

SCENARIOS['launch-timeout'] = golden => runWindow(golden, {}, async (p, add) => {
  p.know('S1');
  p.w.activeSessionId = 'S1';
  mainKnows(p);
  const box = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, null, {}));
  p.env.clock.tick(19999);
  await p.env.settle();
  add('19999 ms: still waiting', { launch: p.outcome(box) });
  p.env.clock.tick(1);
  await p.env.settle();
  add('20 s: gives up with a warning', { launch: p.outcome(box) });
  await p.env.emit('onMoveSessionToWindow', 'N1');
  add('the session that comes late has no relay: it is placed beside the active one', { launch: p.outcome(box) });
});

SCENARIOS['terminal-relay'] = golden => runWindow(golden, {}, async (p, add) => {
  const { w } = p;
  p.know('S1');
  w.activeSessionId = 'S1';
  w.activePtyIds.add('T1');
  const live = await p.start((/** @type {any} */ ww) => ww.openRawTerminalSession({ sessionId: 'T1', type: 'terminal' }, { show: true }));
  add('a terminal that runs is reattached here by the page\'s own function', { result: p.outcome(live) });
  w.eval("replayExpected.add('T2')");
  const expected = await p.start((/** @type {any} */ ww) => ww.openRawTerminalSession({ sessionId: 'T2', type: 'terminal' }));
  add('one being adopted is too', { result: p.outcome(expected) });
  const noId = await p.start((/** @type {any} */ ww) => ww.openRawTerminalSession({ type: 'terminal' }, {}));
  add('a session with no id goes to the page\'s function', { result: p.outcome(noId) });
  const none = await p.start((/** @type {any} */ ww) => ww.openRawTerminalSession(null));
  add('and so does none', { result: p.outcome(none) });
  p.know('T3', { type: 'terminal' });
  const fresh = await p.start((/** @type {any} */ ww) => ww.openRawTerminalSession({ sessionId: 'T3', type: 'terminal', projectPath: '/demo/app' }, {}));
  add('a new terminal is started by the main window (show false), under its id', { result: p.outcome(fresh) });
  await p.env.emit('onMoveSessionToWindow', 'T3');
  add('handed over and adopted: the answer says reattached, and the terminal is shown', { result: p.outcome(fresh) });
  p.know('T4', { type: 'terminal' });
  const quiet = await p.start((/** @type {any} */ ww) => ww.openRawTerminalSession({ sessionId: 'T4', type: 'terminal' }, { show: false }));
  await p.env.emit('onMoveSessionToWindow', 'T4');
  add('show false: adopted and not shown', { result: p.outcome(quiet) });
  p.config.run = () => Promise.resolve(false);
  const refused = await p.start((/** @type {any} */ ww) => ww.openRawTerminalSession({ sessionId: 'T5', type: 'terminal' }, {}));
  add('main refuses: the error text', { result: p.outcome(refused) });
});

// ---- Adopting a session main moved here ----

SCENARIOS['adopt-without-relay'] = golden => runWindow(golden, {}, async (p, add) => {
  p.know('S1');
  p.know('M1');
  await p.env.emit('onMoveSessionToWindow', 'M1');
  add('with no session in focus: adopted and shown quietly, no split', {});
  p.w.activeSessionId = 'S1';
  p.know('M2');
  await p.env.emit('onMoveSessionToWindow', 'M2');
  add('one nobody waits for goes beside the session in focus', {});
  delete p.w.placeTileSplit;
  p.know('M3');
  await p.env.emit('onMoveSessionToWindow', 'M3');
  add('with no placeTileSplit: adopted, not placed', {});
});

SCENARIOS['adopt-rekeyed-and-unknown'] = golden => runWindow(golden, {
  localStorage: { 'sessionRekeys.v1': JSON.stringify([['M1', 'M2']]) },
}, async (p, add) => {
  p.know('M2');
  p.know('T1', { type: 'terminal' });
  p.config.rawResult = { ok: true };
  const relay = await p.start((/** @type {any} */ w) => w.openRawTerminalSession({ sessionId: 'M1', type: 'terminal' }, { show: false }));
  add('a terminal relay under the id M1', { result: p.outcome(relay) });
  await p.env.emit('onMoveSessionToWindow', 'M1');
  add('main moved it under M1, which became M2: the relay is found by the moved id; it is opened under M2', { result: p.outcome(relay) });
  const lost = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, null, { focus: false }));
  await p.env.emit('onMoveSessionToWindow', 'GONE');
  add('a session this window cannot describe: the waiting start ends with nothing', { launch: p.outcome(lost) });
  await p.env.emit('onMoveSessionToWindow', 'GONE-TOO');
  add('and with no relay waiting it is simply dropped', {});
});

SCENARIOS['adopt-fails'] = golden => runEach(golden, [
  ['entry closed', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.know('M1');
    p.config.openMode = 'closed';
    const box = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, null, { focus: true }));
    await p.env.emit('onMoveSessionToWindow', 'M1');
    add('the terminal opened closed: not adopted, the start ends with nothing, nothing is shown', { launch: p.outcome(box) });
  }],
  ['no entry', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.know('M1');
    p.w.activeSessionId = 'S1';
    p.config.openMode = 'none';
    await p.env.emit('onMoveSessionToWindow', 'M1');
    add('openSession left no terminal: not adopted, not placed', {});
  }],
  ['open throws', { window: 'session', sessionId: 'S1' }, async (p, add) => {
    p.know('M1');
    p.config.openMode = 'throw';
    const box = await p.start((/** @type {any} */ w) => w.launchNewSession(PROJECT, null, { focus: true }));
    await p.env.emit('onMoveSessionToWindow', 'M1');
    add('openSession throws: a warning, the ids are let go (replay expectation, quiet), the relay is still waiting', { launch: p.outcome(box) });
    p.env.clock.tick(20000);
    await p.env.settle();
    add('and ends at its time limit', { launch: p.outcome(box) });
  }],
]);

SCENARIOS['adopt-quiet'] = golden => runWindow(golden, {}, async (p, add) => {
  const { w } = p;
  p.know('S1');
  p.know('M1');
  w.showSession('S1');
  w.eval("sessionWindowQuiet.add('Q1')");
  w.showSession('Q1');
  w.showSession('S1');
  add('a quiet id\'s showSession does nothing; others pass through', {});
  w.eval("sessionWindowQuiet.delete('Q1')");
  await p.env.emit('onMoveSessionToWindow', 'M1');
  add('M1 adopted: its terminal was made while it was expected (held until its replay ends), the showSession of openSession was swallowed, the sets are empty again', {});
});

// ---- Leaving, and the window closing ----

SCENARIOS['leave-session-window'] = golden => runWindow(golden, {}, async (p, add) => {
  const { w } = p;
  for (const id of ['S1', 'S2', 'S3']) { p.makeEntry(id); w.activePtyIds.add(id); }
  w.activeSessionId = 'S2';
  await p.env.emit('onSessionOwnerChanged', 'S1', 'main', true);
  add('it is this window\'s: nothing', {});
  await p.env.emit('onSessionOwnerChanged', 'ZZ', 'main', false);
  add('an unknown session: nothing', {});
  const gone = w.openSessions.get('S1');
  await p.env.emit('onSessionOwnerChanged', 'S1', 'main', false);
  add('another window took S1 (not the one shown): mute shadow, out of the split, destroyed without its history or saved terminal; the shown one stays', {
    leaving: { shadow: gone.shadow, disableStdin: gone.terminal.options.disableStdin },
  });
  const shown = w.openSessions.get('S2');
  await p.env.emit('onSessionOwnerChanged', 'S2', 'window', false);
  add('the shown session left: the first one that remains is shown', { leaving: { shadow: shown.shadow, disableStdin: shown.terminal.options.disableStdin } });
  await p.env.emit('onSessionOwnerChanged', 'S3', 'window', false);
  add('the last one leaves: nothing to show', {});
  p.makeEntry('S4');
  delete w.removeFromSplit;
  await p.env.emit('onSessionOwnerChanged', 'S4', 'window', false);
  add('without removeFromSplit it still leaves', {});
});

SCENARIOS['process-exit-closes'] = golden => runWindow(golden, {}, async (p, add) => {
  const { w } = p;
  p.makeEntry('S1');
  p.makeEntry('S2');
  await p.env.emit('onProcessExited', 'ZZ');
  p.env.clock.tick(0);
  add('an unknown session ended: nothing is scheduled', {});
  await p.env.emit('onProcessExited', 'S1');
  add('S1 ended: the check is scheduled for after app.js dealt with it', {});
  w.openSessions.delete('S1');
  p.env.clock.tick(0);
  add('S2 is left: the window stays', {});
  await p.env.emit('onProcessExited', 'S2');
  w.openSessions.delete('S2');
  p.env.clock.tick(0);
  add('the last one ended and was removed: the window closes', {});
  p.makeEntry('S3');
  await p.env.emit('onProcessExited', 'S3');
  p.env.clock.tick(0);
  add('an exit whose entry is still there at the check: the window stays', {});
});

module.exports = { SCENARIOS, GOLDENS, legacySessionWindow };
