// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver in the main window (src/renderer/views/prompt-improver,
// the React rewrite of prompt-improver-view.js), in a jsdom window of the
// golden harness with the main window's globals: where Insert and Replace
// type, what they refuse, how the window names the session.
const test = require('node:test');
const assert = require('node:assert/strict');
const golden = require('../testing/golden');

const skip = golden.missingDeps() || false;
const RULE = '─'.repeat(60);

/** An xterm stand-in whose screen is `lines`, as rowsFromXterm reads it. */
function terminal(id, calls, lines) {
  const cell = (ch) => ({ getWidth: () => 1, getChars: () => ch, isDim: () => 0, isBold: () => 0, isInverse: () => 0, isFgDefault: () => true, getFgColor: () => 0 });
  return {
    cols: 60,
    rows: lines.length,
    focus: () => calls.push(['focus', id]),
    buffer: {
      active: {
        baseY: 0,
        getLine: (y) => {
          const chars = Array.from(lines[y] || '');
          return { length: chars.length, getCell: (x) => cell(chars[x]) };
        },
      },
    },
  };
}

async function setup({ active = 's2', busy = [], ptys = ['s1', 's2'], screen = '❯ fix it' } = {}) {
  const calls = [];
  const lines = [RULE, screen, RULE];
  const openSessions = new Map([
    ['s1', { session: { sessionId: 's1', runtime: 'claude', name: 'Login work', projectPath: '/work/demo' }, terminal: terminal('s1', calls, lines) }],
    ['s2', { session: { sessionId: 's2', runtime: 'codex', name: 'Other', projectPath: '/work/other' }, terminal: terminal('s2', calls, lines) }],
  ]);
  const env = await golden.loadLegacy({
    page: 'index',
    scripts: ['icons.js', 'session-config.js', 'utils.js'],
    api: { api: { platform: 'darwin', sendInput: (id, text) => calls.push(['input', id, text]) } },
    globals: {
      isMac: true,
      openSessions,
      sessionMap: new Map(),
      activePtyIds: new Set(ptys),
      attentionSessions: new Set(),
      sessionBusyState: new Map(busy.map((id) => [id, true])),
      activeSessionId: active,
      showSession: (id) => calls.push(['show', id]),
      focusCommandTerminal: (id) => calls.push(['focusTerminal', id]),
      commandCatalogState: (id) => (busy.includes(id) ? 'busy' : 'idle'),
    },
  });
  const React = require('react');
  const view = await golden.renderReact(React.createElement('div'), { env, lexical: true });
  const main = require('../src/renderer/views/prompt-improver/PromptImproverMain.tsx');
  // The app's state (app/shell/state.ts) and the palette's answers (the module's seam), as the page globals above.
  const state = require('../src/renderer/app/shell/state.ts');
  state.app.activeSessionId = active;
  state.app.activePtyIds = new Set(ptys);
  for (const map of [state.openSessions, state.sessionMap(), state.attentionSessions, state.sessionBusyState]) map.clear();
  for (const [id, entry] of openSessions) state.openSessions.set(id, entry);
  for (const id of busy) state.sessionBusyState.set(id, true);
  main.paletteCalls.focusCommandTerminal = env.window.focusCommandTerminal;
  main.paletteCalls.commandCatalogState = env.window.commandCatalogState;
  main.paletteCalls.showSession = env.window.showSession;
  return { view, calls, openSessions, main };
}

test('Insert goes into the session the window was opened for, and that session is shown', { skip }, async () => {
  const { main, calls, view } = await setup({ active: 's2' });
  const res = main.applyToSession({ sessionId: 's1', cli: 'claude', how: 'insert', readText: 'fix it', readConfident: true, text: 'Fix the login.\nRun the tests.' });
  assert.deepEqual(JSON.parse(JSON.stringify(res)), { ok: true });
  assert.deepEqual(calls[0], ['input', 's1', 'Fix the login.\x1b[13;2uRun the tests.']);
  assert.deepEqual(calls.slice(1), [
    ['show', 's1'],
    ['focusTerminal', 's1'],
  ]);
  await view.unmount();
});

test('Replace clears what was read, then types, in that session only, while it is idle', { skip }, async () => {
  const { main, calls, view } = await setup({ active: 's2' });
  const res = main.applyToSession({ sessionId: 's1', cli: 'claude', how: 'replace', readText: 'fix it', readConfident: true, text: 'Fix the login.' });
  assert.equal(res.ok, true);
  await view.tick(60);
  assert.deepEqual(calls.filter((c) => c[0] === 'input').slice(0, 2), [
    ['input', 's1', `\x05${'\x7f'.repeat(10)}`],
    ['input', 's1', 'Fix the login.'],
  ]);
  await view.unmount();

  const busy = await setup({ busy: ['s1'] });
  assert.match(busy.main.applyToSession({ sessionId: 's1', cli: 'claude', how: 'replace', readText: 'fix it', readConfident: true, text: 'x' }).error, /working/);
  assert.equal(busy.calls.length, 0);
  await busy.view.unmount();

  const changed = await setup({ screen: '❯ fix it now' });
  assert.match(changed.main.applyToSession({ sessionId: 's1', cli: 'claude', how: 'replace', readText: 'fix it', readConfident: true, text: 'x' }).error, /changed since it was read/);
  await changed.view.unmount();

  const gone = await setup({ ptys: ['s2'] });
  assert.match(gone.main.applyToSession({ sessionId: 's1', cli: 'claude', how: 'insert', text: 'x' }).error, /not open in the main window/);
  await gone.view.unmount();
});

test('the window names the session the prompt goes into', { skip }, async () => {
  const { main, view } = await setup();
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { Target } = require('../src/renderer/views/prompt-improver/PromptImprover.tsx');
  const label = main.sessionLabel({ name: 'Login work', projectPath: '/Users/someone/work/demo' });
  assert.deepEqual(JSON.parse(JSON.stringify(label)), { title: 'Login work', folder: 'work/demo' });
  const page = renderToStaticMarkup(React.createElement(Target, { d: { title: 'Login <work>', cli: 'codex', folder: 'work/demo', windowMode: false } }));
  assert.match(page, /Goes into <strong>Login &lt;work&gt;<\/strong> <span class="pi-target-meta">Codex · work\/demo<\/span>/);
  assert.match(page, /If you open it in a window of its own and change session, it still goes here\./);
  const own = renderToStaticMarkup(React.createElement(Target, { d: { title: 'Login work', cli: 'claude', folder: '', windowMode: true } }));
  assert.match(own, /even if another session is in front in the main window\. You do not need to go back to it/);
  await view.unmount();
});

// A session shown in a window of its own keeps a shadow terminal in the main
// window (session-window-host.js): hidden under a placeholder, it still shows
// the screen from when the session left. Read here, its old prompt would pass
// for the live one, and Replace would cut whatever was typed since in the
// other window.
test('a session in a window of its own is not read here, so Replace stays off', { skip }, async () => {
  const { main, calls, openSessions, view } = await setup({ active: 's1', screen: '❯ fix it' });
  const entry = openSessions.get('s1');
  entry.shadow = true;
  const read = main.readSessionPrompt(entry, 'claude');
  assert.equal(read.confident, false);
  assert.equal(read.text, '');
  assert.match(read.reason, /window of its own/);
  // A Replace asked with what an earlier read found is refused too.
  const res = main.applyToSession({ sessionId: 's1', cli: 'claude', how: 'replace', readText: 'fix it', readConfident: true, text: 'Fix the login.' });
  assert.equal(res.ok, false);
  assert.match(res.error, /could not be read for sure|changed since it was read/);
  assert.equal(calls.filter((call) => call[0] === 'input').length, 0, 'nothing typed into the live session');
  // Back in the main window, it is read again.
  entry.shadow = false;
  assert.equal(main.readSessionPrompt(entry, 'claude').confident, true);
  await view.unmount();
});
