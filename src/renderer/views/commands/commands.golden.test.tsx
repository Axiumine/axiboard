// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands palette (command-catalog-view.js; commands.html with
// commands-window.js; the palette under the terminal header in index.html)
// against its React rewrite: the same canned window.api gives the same
// palette, focus, saved pin, api calls and timers, at load and after each key
// and click. Goldens: testing/golden/r2/__goldens__/commands-*.json, captured
// from the legacy view before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/commands/commands.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import type { ReactElement } from 'react';
import { invoke } from '../../../../testing/git-graph/kit';
import { app } from '../../app/shell/state';
import { fillShellMaps } from '../../../../testing/page-doubles/shell-maps';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const load: (id: string) => unknown = createRequire(import.meta.url);
/** The golden harness (CommonJS, untyped), as far as this test uses it. */
interface Harness {
  missingDeps(): string;
  matchGolden(name: string, value: unknown, options: { dir: string }): unknown;
  loadLegacy(options: object): Promise<{ window: Record<string, unknown> }>;
  renderReact(element: ReactElement, options: object): Promise<Page>;
}
const golden = unchecked<Harness>(load('../../../../testing/golden/index.js'));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r2/__goldens__');
const missing: string = golden.missingDeps();
const skip = !!missing;
const TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);

const AGENT_ENTRIES = [
  { id: 'claude:slash:compact', cli: 'claude', kind: 'slash', command: '/compact', name: 'compact', inputArgs: '[instructions]', description: 'Summarize the <conversation>', outputBehavior: 'Prints a summary.', source: 'official-docs', docUrl: 'https://example.com/docs/compact', group: 'Context' },
  { id: 'claude:slash:exit', cli: 'claude', kind: 'slash', command: '/exit', name: 'exit', aliases: ['quit'], description: 'Exit the CLI', source: 'official-docs', flags: ['endsSession'] },
  { id: 'claude:slash:add-dir', cli: 'claude', kind: 'slash', command: '/add-dir', name: 'add-dir', inputArgs: '<path>', argsRequired: true, description: 'Add a directory', source: 'official-docs', requires: '9.0.0' },
  { id: 'claude:slash:model', cli: 'claude', kind: 'slash', command: '/model', name: 'model', acceptedValues: ['opus', 'sonnet'], description: 'Pick the model', source: 'official-docs', flags: ['opensMenu', 'runsWhileBusy'], requires: '1.0.0' },
  { id: 'claude:skill:deploy', cli: 'claude', kind: 'skill', command: '/deploy', name: 'deploy', description: 'Ship the demo shop', source: 'project', origin: '.claude/skills/deploy', bundled: 'skill' },
  { id: 'claude:mcp:docs', cli: 'claude', kind: 'mcp', command: '/mcp__docs__search', name: 'docs search', description: 'Search the docs server', source: 'config' },
  { id: 'claude:flag:model', cli: 'claude', kind: 'flag', command: '--model', name: '--model', description: 'Sets the model', source: 'official-docs', example: 'claude --model opus' },
  { id: 'claude:shortcut:ctrl-r', cli: 'claude', kind: 'shortcut', command: 'Ctrl+R', name: 'Ctrl+R', description: 'Search history', source: 'official-docs' },
];

const agentCatalog = {
  cli: 'claude',
  target: 'agent',
  version: { session: '2.1.0' },
  docs: { generatedAt: '2025-11-02T10:00:00Z', refreshedAt: '2025-12-20T08:00:00Z', origin: 'refreshed' },
  entries: AGENT_ENTRIES,
  notes: ['Some commands need a <newer> CLI.', 'Plugins are listed by name.'],
};

const codexCatalog = {
  cli: 'codex',
  target: 'terminal',
  version: { installed: '0.9.1' },
  docs: { origin: 'bundled' },
  entries: [
    { id: 'codex:cli:exec', cli: 'codex', kind: 'cli', command: 'codex exec', name: 'exec', description: 'Run once', source: 'cli-source' },
    { id: 'codex:flag:json', cli: 'codex', kind: 'flag', command: '--json', name: '--json', description: 'JSON lines', source: 'cli-source' },
    { id: 'codex:slash:init', cli: 'codex', kind: 'slash', command: '/init', name: 'init', description: 'Write AGENTS.md', source: 'official-docs', flags: ['writesFiles'] },
  ],
};
const claudeShellCatalog = { ...agentCatalog, target: 'terminal', notes: [] };

type Results = Record<string, unknown>;
const ok = (value: unknown) => () => Promise.resolve(value);

export const WINDOW_SCENARIOS: Record<string, { url: string; results: Results }> = {
  agent: {
    url: 'http://localhost/commands.html?session=s1&runtime=claude&title=Fix%20the%20cart',
    results: { getCommandCatalogClis: ok(['claude', 'codex']), getCommandCatalog: ok(agentCatalog), getSessionAgents: ok([]), writeClipboard: ok(undefined) },
  },
  terminal: {
    url: 'http://localhost/commands.html?session=t1&type=terminal&title=Shell&cli=codex',
    results: {
      getCommandCatalogClis: ok(['claude', 'codex']),
      getCommandCatalog: (_id: string, opts: { cli?: string }) => Promise.resolve(opts.cli === 'codex' ? codexCatalog : claudeShellCatalog),
      writeClipboard: ok(undefined),
    },
  },
  none: {
    url: 'http://localhost/commands.html?session=s9&runtime=codex',
    results: { getCommandCatalogClis: ok(['codex']), getCommandCatalog: ok(null), getSessionAgents: ok([]) },
  },
  unsupported: {
    url: 'http://localhost/commands.html?session=s9&runtime=opencode',
    results: { getCommandCatalogClis: () => Promise.reject(new Error('no')) },
  },
  nosession: { url: 'http://localhost/commands.html', results: {} },
};

const TOOL_WINDOW = new Set(['getWindowOnTop', 'setWindowOnTop']);

export interface View {
  document: Document;
  window: Record<string, unknown>;
  localStorage: { dump(): Record<string, string> };
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  dispatch(selector: string, type: string, init?: Record<string, unknown>, ctor?: string): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  run(fn: (win: Record<string, unknown>) => unknown): Promise<unknown>;
  tick(ms: number): Promise<void>;
}

/** A page of the harness with a view rendered in it. */
type Page = View & { unmount(): Promise<void>; fake: { api: Record<string, () => void> } };

/** The palette (or the body's text with none), the focus, the title, the saved pin and the calls. */
export function shot(view: View) {
  const doc = view.document;
  const palette = doc.querySelector('.cmdp');
  const active = doc.activeElement;
  return {
    html: palette ? view.html('.cmdp') : '',
    text: palette ? '' : (doc.body.textContent || '').trim(),
    bodyClass: doc.body.className,
    title: doc.title,
    focus: active && active !== doc.body ? `${active.tagName.toLowerCase()}.${active.className}` : null,
    storage: view.localStorage.dump(),
    calls: view.fake.take().filter((call) => !TOOL_WINDOW.has(call.method)),
  };
}

export async function windowScenario(view: View, name: string) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  if (name === 'agent') {
    await view.keydown('.cmdp-search', 'ArrowDown');
    await view.keydown('.cmdp-search', 'ArrowDown');
    out.down2 = shot(view);
    await view.keydown('.cmdp-search', 'ArrowUp');
    await view.keydown('.cmdp-search', 'ArrowUp');
    await view.keydown('.cmdp-search', 'ArrowUp');
    out.wrapped = shot(view);
    await view.keydown('.cmdp-search', 'Tab');
    out.tab = shot(view);
    await view.keydown('.cmdp-search', 'Tab', { shiftKey: true });
    await view.keydown('.cmdp-search', 'Tab', { shiftKey: true }); // the installers, last (installers-tab.test.tsx)
    await view.keydown('.cmdp-search', 'Tab', { shiftKey: true });
    out.tabBack = shot(view);
    await view.click('[data-tab="commands"]');
    await view.click('.cmdp-row[data-index="1"]');
    out.selectExit = shot(view);
    await view.keydown('.cmdp-search', 'Enter', { ctrlKey: true });
    out.askRun = shot(view);
    await view.keydown('.cmdp-search', 'Escape');
    out.escConfirm = shot(view);
    await view.click('[data-act="run"]');
    await view.click('[data-act="confirm"]');
    out.ranExit = shot(view);
    await view.tick(80);
    out.enter = shot(view);
    await view.click('.cmdp-row[data-index="0"]');
    await view.click('.cmdp-row[data-index="0"]');
    out.insertedByRow = shot(view);
    await view.click('[data-act="docs"]');
    out.docs = shot(view);
    await view.input('.cmdp-search', 'mod');
    out.searched = shot(view);
    await view.keydown('.cmdp-search', 'Enter');
    out.searchEnter = shot(view);
    await view.input('.cmdp-search', 'zzzz');
    out.nothing = shot(view);
    await view.keydown('.cmdp-search', 'Escape');
    out.cleared = shot(view);
    await view.emit('onCliBusyState', 's1', true);
    out.busy = shot(view);
    await view.emit('onCliBusyState', 'other', false);
    await view.emit('onTerminalNotification', 's1', 'Needs you', 'attention');
    out.attention = shot(view);
    await view.keydown('.cmdp-search', 'Enter');
    out.askInsert = shot(view);
    await view.click('[data-act="cancel"]');
    await view.keydown('.cmdp-search', 'Enter');
    await view.keydown('.cmdp-search', 'Enter');
    out.insertConfirmed = shot(view);
    await view.emit('onTerminalNotification', 's1', '', 'idle');
    await view.keydown('.cmdp-row[data-index="2"]', 'Enter');
    out.idle = shot(view);
    view.fake.setResult('getCommandCatalog', ok({ ...agentCatalog, version: { session: '9.1.0' }, entries: AGENT_ENTRIES.slice(1) }));
    await view.emit('onCommandCatalogUpdated', { cli: 'codex' });
    await view.emit('onCommandCatalogUpdated', { cli: 'claude' });
    out.updated = shot(view);
    await view.click('[data-tool="close"]');
    out.closeAsked = shot(view);
  }
  if (name === 'terminal') {
    await view.keydown('.cmdp-search', 'Enter');
    out.execEnter = shot(view);
    await view.keydown('.cmdp-search', 'ArrowDown');
    await view.keydown('.cmdp-search', 'Enter');
    out.flagEnter = shot(view);
    await view.keydown('.cmdp-search', 'Tab');
    out.commandsTab = shot(view);
    await view.click('[data-act="copy"]');
    out.copied = shot(view);
    await view.click('[data-cli="claude"]');
    out.claude = shot(view);
    await view.click('[data-cli="claude"]');
    await view.keydown('.cmdp-search', 'Enter', { ctrlKey: true });
    out.noRunInShell = shot(view);
  }
  return out;
}

const reactEntry = path.join(import.meta.dirname, 'CommandPalette.tsx');
for (const [name, { url, results }] of Object.entries(WINDOW_SCENARIOS)) {
  test(`commands window React equals legacy: ${name}`, { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
    const { renderCommandsWindow } = await import('../../../../testing/page-names/views/commands/CommandPalette');
    const react = await renderCommandsWindow(golden, { url, results, time: NOW });
    react.window.close = () => {
      must(react.fake.api.windowClose)();
    };
    const out = await windowScenario(react, name);
    await react.unmount();
    golden.matchGolden(`commands-window-${name}`, out, { dir: GOLDENS });
  });
}

// ---- In the main window (index.html): the button in the terminal header,
// Mod+Shift+K, a click outside, the pin, and a window of its own. ----

const MAIN_SCRIPTS = ['icons.js', 'session-config.js', 'utils.js', 'command-catalog-model.js'];

export function mainGlobals(log: unknown[][]) {
  const terminal = (id: string) => ({
    focus: () => {
      log.push(['focus', id]);
    },
  });
  return {
    isMac: false,
    activeSessionId: 's1',
    openSessions: new Map<string, unknown>([
      ['s1', { session: { sessionId: 's1', runtime: 'claude', name: 'Fix the <cart>' }, terminal: terminal('s1') }],
      ['s2', { session: { sessionId: 's2', runtime: 'opencode' }, terminal: terminal('s2') }],
    ]),
    sessionMap: new Map<string, unknown>(),
    attentionSessions: new Set<string>(),
    sessionBusyState: new Map<string, boolean>(),
  };
}

/** Points the palette at `globals` as the app's state (app/shell/state.ts); returns what puts it back. */
function pointMainWindow(globals: ReturnType<typeof mainGlobals>): () => void {
  const active = app.activeSessionId;
  app.activeSessionId = globals.activeSessionId;
  const emptyMaps = fillShellMaps(globals);
  return () => {
    app.activeSessionId = active;
    emptyMaps();
  };
}

function mainShot(view: View, log: unknown[][]) {
  const palette = view.document.querySelector<HTMLElement>('.cmdp');
  return {
    ...shot(view),
    controlsHtml: view.html('#terminal-header-controls'),
    host: log.splice(0),
    paletteCount: view.document.querySelectorAll('.cmdp').length,
    paletteParent: palette?.parentElement?.tagName.toLowerCase() ?? null,
  };
}

export async function mainScenario(view: View, log: unknown[][]) {
  const out: Record<string, unknown> = {};
  await view.run((win) => invoke(win, 'initCommandCatalog'));
  out.init = mainShot(view, log);
  await view.click('#command-catalog-btn');
  out.opened = mainShot(view, log);
  await view.dispatch('#terminal-stop-btn', 'mousedown', {}, 'MouseEvent');
  out.outside = mainShot(view, log);
  await view.dispatch('body', 'keydown', { key: 'K', code: 'KeyK', shiftKey: true, ctrlKey: true }, 'KeyboardEvent');
  out.byKey = mainShot(view, log);
  await view.dispatch('body', 'keydown', { key: 'K', code: 'KeyK', shiftKey: true, ctrlKey: true }, 'KeyboardEvent');
  out.toggledOff = mainShot(view, log);
  await view.click('#command-catalog-btn');
  await view.click('[data-tool="pin"]');
  out.pinned = mainShot(view, log);
  await view.dispatch('#terminal-stop-btn', 'mousedown', {}, 'MouseEvent');
  await view.keydown('.cmdp-search', 'Enter');
  out.pinnedStays = mainShot(view, log);
  app.activeSessionId = 's2';
  await view.run((win) => invoke(win, 'updateCommandCatalogButton'));
  out.otherSession = mainShot(view, log);
  app.activeSessionId = 's1';
  await view.run((win) => invoke(win, 'updateCommandCatalogButton'));
  await view.click('#command-catalog-btn');
  out.reopenedPinned = mainShot(view, log);
  await view.click('[data-tool="pin"]');
  await view.keydown('.cmdp-search', 'Enter');
  out.insertCloses = mainShot(view, log);
  await view.click('#command-catalog-btn');
  await view.keydown('.cmdp-search', 'Escape');
  out.escape = mainShot(view, log);
  await view.click('#command-catalog-btn');
  await view.click('[data-tool="close"]');
  out.closeTool = mainShot(view, log);
  await view.click('#command-catalog-btn');
  await view.click('[data-tool="window"]');
  out.ownWindow = mainShot(view, log);
  return out;
}

const MAIN_RESULTS = { getCommandCatalogClis: ok(['claude']), getCommandCatalog: ok(agentCatalog), getSessionAgents: ok([]) };
// R21: the drop zone over the sidebar was markup of index.html; the islands render it now (testing/r21-islands-classic.js).
const { r21InstallDropZone } = unchecked<{ r21InstallDropZone(win: { eval(code: string): unknown }): unknown }>(load('../../../../testing/r21-islands-classic.js'));
const indexIslands = (env: { window: { eval(code: string): unknown } }) => r21InstallDropZone(env.window);

test('commands main window React equals legacy', { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
  const log: unknown[][] = [];
  const { renderCommandsMain } = await import('../../../../testing/page-names/views/commands/CommandPalette');
  const react = await renderCommandsMain(golden, { page: 'index', scripts: MAIN_SCRIPTS, results: MAIN_RESULTS, time: NOW, beforeScripts: indexIslands });
  const restore = pointMainWindow(mainGlobals(log));
  const out = await mainScenario(react, log).finally(restore);
  await react.unmount();
  golden.matchGolden('commands-main', out, { dir: GOLDENS });
});
