// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal's Commands palette (src/renderer/views/commands/controller.ts,
// the React rewrite of command-catalog-view.js), run in a jsdom window of the
// golden harness with the main window's globals: which sessions get the
// button, what a pick sends to the session, when Run asks first.
const test = require('node:test');
const assert = require('node:assert/strict');
const golden = require('../testing/golden');

const skip = golden.missingDeps() || false;

const ENTRIES = [
  { id: 'claude:slash:compact', cli: 'claude', kind: 'slash', command: '/compact', name: 'compact', inputArgs: '[instructions]', description: 'Summarize', source: 'official-docs', docUrl: 'https://code.claude.com/docs/en/commands#all-commands' },
  { id: 'claude:slash:exit', cli: 'claude', kind: 'slash', command: '/exit', name: 'exit', description: 'Exit the CLI', source: 'official-docs', flags: ['endsSession'] },
  { id: 'claude:slash:add-dir', cli: 'claude', kind: 'slash', command: '/add-dir', name: 'add-dir', inputArgs: '<path>', argsRequired: true, description: 'Add a directory', source: 'official-docs' },
  { id: 'claude:flag:model', cli: 'claude', kind: 'flag', command: '--model', name: '--model', description: 'Sets the model', source: 'official-docs', example: 'claude --model opus' },
];

/** The controller in a page with these sessions; `calls` records what reaches the session and the api. */
async function setup({ sessions = {}, attention = [], busy = [], active = 's1' } = {}) {
  const calls = [];
  const timers = [];
  const openSessions = new Map(Object.entries(sessions).map(([id, s]) => [id, { session: s, terminal: { focus: () => calls.push(['focus', id]) } }]));
  const env = golden.createEnv({
    api: {
      api: {
        platform: 'darwin',
        sendInput: (id, text) => calls.push(['input', id, text]),
        writeClipboard: async (text) => calls.push(['copy', text]),
        openExternal: (url) => calls.push(['open', url]),
        getCommandCatalogClis: async () => ['claude'],
        getCommandCatalog: async () => null,
      },
    },
    globals: {
      isMac: true,
      openSessions,
      sessionMap: new Map(),
      attentionSessions: new Set(attention),
      sessionBusyState: new Map(busy.map((id) => [id, true])),
      activeSessionId: active,
    },
  });
  env.window.setTimeout = (fn, ms) => {
    timers.push(ms);
    fn();
  };
  const React = require('react');
  const view = await golden.renderReact(React.createElement('div'), { env, lexical: true });
  // The app's state the palette reads (app/shell/state.ts), as the page globals above.
  const state = require('../src/renderer/app/shell/state.ts');
  state.app.activeSessionId = active;
  for (const map of [state.openSessions, state.sessionMap(), state.attentionSessions, state.sessionBusyState]) map.clear();
  for (const [id, entry] of openSessions) state.openSessions.set(id, entry);
  for (const id of attention) state.attentionSessions.add(id);
  for (const id of busy) state.sessionBusyState.set(id, true);
  const { CommandPaletteController } = require('../src/renderer/views/commands/controller.ts');
  const { setupCommandsMain, commandsMain } = require('../src/renderer/views/commands/CommandPalette.tsx');
  const { controller } = setupCommandsMain();
  const fns = commandsMain();
  controller.clis = ['claude'];
  return { env, view, controller, fns, calls, timers, CommandPaletteController };
}

/** Open the palette on the session in front with these entries, `selected` picked. */
function open(controller, { selected = 0, target = 'agent', sessionId = 's1', tab = 'commands' } = {}) {
  controller.palette = {
    sessionId,
    catalog: { cli: 'claude', target, version: { session: '2.1.331' }, docs: { origin: 'bundled' }, entries: ENTRIES },
    empty: null,
    tab,
    query: '',
    selected,
    cli: 'claude',
    confirm: null,
    anchor: null,
    window: false,
    pinned: false,
  };
}

test('the button shows for sessions of a CLI with a catalog, and for plain shells', { skip }, async () => {
  const { fns, view } = await setup();
  const has = (s) => fns.sessionHasCommandCatalog(s);
  assert.equal(has({ runtime: 'claude' }), true);
  assert.equal(has({}), true);
  assert.equal(has({ runtime: 'codex' }), false);
  assert.equal(has({ type: 'terminal' }), true);
  assert.equal(has(null), false);
  await view.unmount();
});

test('the session state the rules use', { skip }, async () => {
  const { fns, view } = await setup({ attention: ['a'], busy: ['b', 'a'] });
  assert.equal(fns.commandCatalogState('a'), 'attention');
  assert.equal(fns.commandCatalogState('b'), 'busy');
  assert.equal(fns.commandCatalogState('c'), 'idle');
  await view.unmount();
});

test('the target is the session in front, by its id now', { skip }, async () => {
  const { fns, view } = await setup({ sessions: { s1: { sessionId: 'real-1', runtime: 'claude' } } });
  const target = fns.commandCatalogTarget();
  assert.equal(target.sessionId, 'real-1');
  require('../src/renderer/app/shell/state.ts').app.activeSessionId = null;
  assert.equal(fns.commandCatalogTarget(), null);
  await view.unmount();
});

test('Insert types the command and a space, no Enter, and goes back to the terminal', { skip }, async () => {
  const { controller, calls, view } = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } } });
  open(controller);
  await controller.act('primary');
  assert.deepEqual(calls, [
    ['input', 's1', '/compact '],
    ['focus', 's1'],
  ]);
  assert.equal(controller.palette, null);
  await view.unmount();
});

test('Run types the command, then Enter 80 ms later', { skip }, async () => {
  const { controller, calls, timers, view } = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } } });
  open(controller);
  await controller.act('run');
  assert.deepEqual(calls, [
    ['input', 's1', '/compact '],
    ['input', 's1', '\r'],
    ['focus', 's1'],
  ]);
  assert.deepEqual(timers, [80]);
  await view.unmount();
});

test('Run asks first for a command that ends the session, and runs after the answer', { skip }, async () => {
  const { controller, calls, view } = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } } });
  open(controller, { selected: 1 });
  await controller.act('run');
  assert.deepEqual(calls, []);
  assert.match(controller.palette.confirm.question, /^Run \/exit\? It ends the session/);
  await controller.act('confirm');
  assert.deepEqual(calls, [
    ['input', 's1', '/exit '],
    ['input', 's1', '\r'],
    ['focus', 's1'],
  ]);
  await view.unmount();
});

test('Run does nothing for a command that needs an argument, or while the session works', { skip }, async () => {
  const one = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } } });
  open(one.controller, { selected: 2 });
  await one.controller.act('run');
  assert.deepEqual(one.calls, []);
  await one.view.unmount();
  const two = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } }, busy: ['s1'] });
  open(two.controller);
  await two.controller.act('run');
  assert.deepEqual(two.calls, []);
  // Insert still works while it works: the command waits for the turn.
  await two.controller.act('insert');
  assert.deepEqual(two.calls[0], ['input', 's1', '/compact ']);
  await two.view.unmount();
});

test('while the CLI waits for an answer, Insert asks first', { skip }, async () => {
  const { controller, calls, view } = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } }, attention: ['s1'] });
  open(controller);
  await controller.act('primary');
  assert.deepEqual(calls, []);
  assert.match(controller.palette.confirm.question, /waiting for your answer/);
  await controller.act('confirm');
  assert.deepEqual(calls[0], ['input', 's1', '/compact ']);
  await view.unmount();
});

test('a flag in a CLI session is copied; Docs opens the page', { skip }, async () => {
  const { controller, calls, view } = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } } });
  open(controller, { selected: 0, tab: 'cli' });
  await controller.act('primary');
  assert.deepEqual(calls, [['copy', 'claude --model opus']]);
  assert.notEqual(controller.palette, null);
  open(controller, { selected: 0 });
  await controller.act('docs');
  assert.deepEqual(calls[1], ['open', 'https://code.claude.com/docs/en/commands#all-commands']);
  await view.unmount();
});

test('the details offer Run only when it can run, and say why not', { skip }, async () => {
  const { view } = await setup();
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { Details } = require('../src/renderer/views/commands/CommandPalette.tsx');
  const palette = { confirm: null };
  const html = (entry, catalog, state) => renderToStaticMarkup(React.createElement(Details, { entry, catalog, state, palette, isMac: true, act: () => {} }));
  const catalog = { cli: 'claude', target: 'agent', version: {}, entries: ENTRIES };
  const ok = html(ENTRIES[0], catalog, 'idle');
  assert.match(ok, /data-act="insert">Insert</);
  assert.match(ok, /data-act="run" title=/);
  assert.doesNotMatch(ok, /data-act="run" disabled/);
  const needs = html(ENTRIES[2], catalog, 'idle');
  // React writes the attribute as disabled="".
  assert.match(needs, /data-act="run" disabled(="")? title="Needs &lt;path&gt;/);
  const shell = html(ENTRIES[3], { ...catalog, target: 'terminal' }, 'idle');
  assert.match(shell, /data-act="insert">Insert</);
  assert.doesNotMatch(shell, /data-act="run"/);
  assert.match(html(undefined, catalog, 'idle'), /Nothing matches/);
  await view.unmount();
});

test('Mod+Shift+K is the palette key', { skip }, async () => {
  const { controller, view } = await setup();
  const key = (over) => controller.isPaletteKey({ code: 'KeyK', shiftKey: true, altKey: false, metaKey: true, ctrlKey: false, ...over });
  assert.equal(key({}), true);
  assert.equal(key({ shiftKey: false }), false);
  assert.equal(key({ metaKey: false, ctrlKey: true }), false);
  assert.equal(key({ code: 'KeyJ' }), false);
  await view.unmount();
});

test('pinned, the palette stays open after a pick and when the click is outside it', { skip }, async () => {
  const { controller, calls, view } = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } } });
  open(controller);
  controller.palette.pinned = true;
  await controller.act('primary');
  assert.deepEqual(calls, [
    ['input', 's1', '/compact '],
    ['focus', 's1'],
  ]);
  assert.notEqual(controller.palette, null);
  controller.outside({ target: {} });
  assert.notEqual(controller.palette, null);
  controller.palette.pinned = false;
  controller.outside({ target: {} });
  assert.equal(controller.palette, null);
  await view.unmount();
});

test('in a window of its own, the palette is the window: a pick, Escape or the key never close it', { skip }, async () => {
  const { controller, calls, view } = await setup({ sessions: { s1: { sessionId: 's1', runtime: 'claude' } } });
  open(controller);
  controller.palette.window = true;
  await controller.act('run');
  assert.deepEqual(calls.slice(0, 2), [
    ['input', 's1', '/compact '],
    ['input', 's1', '\r'],
  ]);
  controller.key({ key: 'Escape', preventDefault() {} });
  controller.outside({ target: {} });
  assert.notEqual(controller.palette, null);
  controller.host.inWindow = true;
  controller.toggle();
  assert.notEqual(controller.palette, null);
  await view.unmount();
});
