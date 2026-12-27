// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window (prompt-improver-view.js; prompt-improver.html
// with prompt-improver-window.js) against its React rewrite: the same canned
// window.api gives the same dialog, focus, title, api calls and window close,
// while idle, running, with a result and on errors.
// Goldens: testing/golden/r2/__goldens__/prompt-improver-*.json, captured from
// the legacy view before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/prompt-improver/prompt-improver.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { app, attentionSessions, openSessions, sessionBusyState, sessionMap } from '../../app/shell/state';
import { paletteCalls } from './PromptImproverMain';
import { must } from '../../../../testing/must';
import { golden } from '../../../../testing/golden-api';

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r2/__goldens__');
const missing: string = golden.missingDeps();
const skip = !!missing;
const TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);
const URL = 'http://localhost/prompt-improver.html?token=t-1';

const ok = (value: unknown) => () => Promise.resolve(value);

/** improvePrompt answers when the test says so, to see the window while it runs. */
function deferred() {
  const pending: ((value: unknown) => void)[] = [];
  return {
    call: () =>
      new Promise((resolve) => {
        pending.push(resolve);
      }),
    answer: (value: unknown) => {
      const next = pending.shift();
      if (next) next(value);
    },
  };
}

const settings = { settings: { enabled: true, engine: 'session', context: 'recent' } };
const baseState = {
  sessionId: 's1',
  cli: 'claude',
  title: 'Fix the <cart>',
  folder: 'user/demo-shop',
  read: { text: 'make it faster', confident: true, reason: null },
  original: 'make it faster',
  mode: 'recent',
};

type Scenario = { results: Record<string, unknown>; improve?: ReturnType<typeof deferred> };

export function scenarios(): Record<string, Scenario> {
  const improve = deferred();
  const typical = {
    improve,
    results: {
      getPromptImproverWindowState: ok(baseState),
      getPromptImproverSettings: ok(settings),
      improvePrompt: improve.call,
      cancelPromptImprovement: ok({ ok: true }),
      writeClipboard: ok(undefined),
      applyPromptImprovement: ok({ ok: false, error: 'The session is gone.' }),
    },
  };
  return {
    typical,
    result: {
      results: {
        getPromptImproverWindowState: ok({ ...baseState, read: { text: '', confident: false, reason: 'The terminal is not open.' }, original: 'a b', improved: 'Do A, then B.', engine: 'codex', ms: 2500, mode: 'none' }),
        getPromptImproverSettings: () => Promise.reject(new Error('no settings')),
        applyPromptImprovement: ok({ ok: true }),
      },
    },
    empty: {
      results: { getPromptImproverWindowState: ok({ ...baseState, original: '   ', read: { text: '', confident: true, reason: null } }), getPromptImproverSettings: ok(settings) },
    },
    failing: {
      results: { getPromptImproverWindowState: ok({ ...baseState, title: '' }), getPromptImproverSettings: ok(settings), improvePrompt: () => Promise.reject(new Error('CLI not signed in')) },
    },
    nostate: { results: { getPromptImproverWindowState: ok(null), getPromptImproverSettings: ok(settings) } },
  };
}

export interface View {
  document: Document;
  window: Window & typeof globalThis;
  localStorage: { dump(): Record<string, string> };
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void; api: Record<string, unknown> };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  change(selector: string, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  run(fn: (win: View['window']) => unknown): Promise<unknown>;
  tick(ms: number): Promise<void>;
}

export function shot(view: View) {
  const doc = view.document;
  const active = doc.activeElement;
  return {
    html: view.html('#pi-window-root'),
    title: doc.title,
    bodyClass: doc.body.className,
    focus: active && active !== doc.body ? `${active.tagName.toLowerCase()}#${active.id}.${active.className}` : null,
    storage: view.localStorage.dump(),
    calls: view.fake.take(),
  };
}

export async function scenario(view: View, name: string, s: Scenario) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  if (name === 'typical') {
    await view.input('#pi-source', 'make the cart faster');
    await view.change('.pi-mode', 'none');
    out.edited = shot(view);
    await view.click('.pi-improve');
    out.running = shot(view);
    await view.keydown('#pi-source', 'Escape');
    out.stopAsked = shot(view);
    await view.run(() => must(s.improve).answer({ ok: false, cancelled: true }));
    out.cancelled = shot(view);
    await view.keydown('#pi-source', 'Enter', { ctrlKey: true });
    out.runningByKey = shot(view);
    await view.run(() => must(s.improve).answer({ ok: true, text: 'Make the <cart> page load in under 1 s.', engine: 'claude', ms: 1234 }));
    out.result = shot(view);
    await view.input('#pi-result', 'Make the cart page fast.');
    await view.click('.pi-copy');
    out.copied = shot(view);
    await view.click('.pi-insert');
    out.insertFailed = shot(view);
    await view.click('.pi-again');
    out.again = shot(view);
    await view.run(() => must(s.improve).answer({ ok: false, error: '' }));
    out.againFailed = shot(view);
    await view.click('.pi-improve');
    await view.run((win) => {
      win.dispatchEvent(new win.Event('beforeunload'));
    });
    out.unloadWhileRunning = shot(view);
    await view.run(() => must(s.improve).answer({ ok: true, text: 'Third.', ms: 0 }));
    await view.keydown('#pi-result', 'Escape');
    await view.keydown('#pi-result', 'Enter', { metaKey: true });
    out.replaceByKey = shot(view);
  }
  if (name === 'result') {
    await view.keydown('#pi-result', 'Enter', { ctrlKey: true });
    out.inserted = shot(view);
  }
  if (name === 'empty') {
    await view.click('.pi-improve');
    out.checked = shot(view);
    await view.click('.pi-cancel');
    out.closed = shot(view);
  }
  if (name === 'failing') {
    await view.click('.pi-improve');
    out.failed = shot(view);
  }
  return out;
}

/** Calls `holder[name]`, a function no type declares (a stand-in of the fake api, a function a page publishes). */
function call(holder: object, name: string): unknown {
  const held: unknown = Reflect.get(holder, name);
  if (typeof held !== 'function') throw new TypeError(`${name} is not a function`);
  return Reflect.apply(held, holder, []);
}

async function setup(view: View) {
  view.window.close = () => {
    call(view.fake.api, 'windowClose');
  };
}

const reactEntry = path.join(import.meta.dirname, 'PromptImprover.tsx');
for (const name of Object.keys(scenarios())) {
  test(`prompt improver window React equals legacy: ${name}`, { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
    const s = must(scenarios()[name]);
    const { renderPromptImproverWindow } = await import('./PromptImprover');
    const react: View & { unmount(): Promise<void> } = await renderPromptImproverWindow(golden, { url: URL, results: s.results, time: NOW });
    await setup(react);
    const out = await scenario(react, name, s);
    await react.unmount();
    golden.matchGolden(`prompt-improver-window-${name}`, out, { dir: GOLDENS });
  });
}

// ---- In the main window (index.html): the button after Commands, the
// overlay over the page, the prompt read from the terminal, Replace and
// Insert typed into it, and the apply requests of a window of its own. ----

/** An xterm stand-in whose screen is `lines` (plain text), as rowsFromXterm reads it. */
export function fakeTerminal(lines: string[], log: unknown[][], id: string) {
  const cell = (ch: string) => ({
    getWidth: () => 1,
    getChars: () => ch,
    isDim: () => 0,
    isBold: () => 0,
    isInverse: () => 0,
    isFgDefault: () => true,
    getFgColor: () => 0,
  });
  const term = {
    lines,
    cols: 100,
    rows: 0,
    focus: () => {
      log.push(['focus', id]);
    },
    buffer: {
      active: {
        baseY: 0,
        getLine: (y: number) => {
          const text = term.lines[y];
          if (text === undefined) return undefined;
          const chars = Array.from(text);
          return { length: chars.length, getCell: (x: number) => cell(must(chars[x])) };
        },
      },
    },
  };
  Object.defineProperty(term, 'rows', { get: () => term.lines.length });
  return term;
}

const RULE = '─'.repeat(100);
export const claudeScreen = (prompt: string) => ['  Some answer', '', RULE, `❯ ${prompt}`, RULE, '  Model: Opus'];

export function mainGlobals(log: unknown[][]) {
  const s1 = fakeTerminal(claudeScreen('make it faster'), log, 's1');
  return {
    isMac: false,
    activeSessionId: 's1',
    openSessions: new Map<string, unknown>([
      ['s1', { session: { sessionId: 's1', runtime: 'claude', name: 'Fix the <cart>', projectPath: '/home/user/demo-shop' }, terminal: s1 }],
      ['s2', { session: { sessionId: 's2', type: 'terminal' }, terminal: fakeTerminal(['$ ls'], log, 's2') }],
      ['s3', { session: { sessionId: 's3', runtime: 'codex', summary: 'Shadowed' }, terminal: fakeTerminal([], log, 's3'), shadow: true }],
    ]),
    sessionMap: new Map<string, unknown>(),
    attentionSessions: new Set<string>(),
    sessionBusyState: new Map<string, boolean>(),
    activePtyIds: new Set(['s1', 's3']),
    showSession: (id: string) => {
      log.push(['showSession', id]);
    },
  };
}

/** Points the improver and the palette at `globals` as the app's state (app/shell/state.ts); returns what puts it back. */
function pointMainWindow(globals: ReturnType<typeof mainGlobals>): () => void {
  const lets = { activeSessionId: app.activeSessionId, activePtyIds: app.activePtyIds };
  app.activeSessionId = globals.activeSessionId;
  app.activePtyIds = globals.activePtyIds;
  const fill = <K, V>(map: Map<K, V>, from: Map<K, V>) => {
    map.clear();
    for (const [k, v] of from) map.set(k, v);
  };
  fill(openSessions as Map<string, unknown>, globals.openSessions);
  fill(sessionMap() as Map<string, unknown>, globals.sessionMap);
  for (const id of globals.attentionSessions) attentionSessions.add(id);
  fill(sessionBusyState, globals.sessionBusyState);
  const show = paletteCalls.showSession;
  paletteCalls.showSession = globals.showSession;
  return () => {
    paletteCalls.showSession = show;
    Object.assign(app, lets);
    openSessions.clear();
    sessionMap().clear();
    attentionSessions.clear();
    sessionBusyState.clear();
  };
}

interface MainView extends View {
  emit(method: string, ...args: unknown[]): Promise<number>;
  dispatch(selector: string, type: string, init?: Record<string, unknown>, ctor?: string): Promise<unknown>;
}

function mainShot(view: MainView, log: unknown[][]) {
  const doc = view.document;
  const overlay = doc.querySelector('.gg-dialog-overlay');
  const active = doc.activeElement;
  return {
    controlsHtml: view.html('#terminal-header-controls'),
    gridHtml: view.html('#grid-probe'),
    overlayHtml: overlay ? view.html('.gg-dialog-overlay') : '',
    overlayParent: overlay?.parentElement?.tagName.toLowerCase() ?? null,
    focus: active && active !== doc.body ? `${active.tagName.toLowerCase()}#${active.id}.${active.className}` : null,
    storage: view.localStorage.dump(),
    calls: view.fake.take(),
    host: log.splice(0),
  };
}

export async function mainScenario(view: MainView, log: unknown[][], improve: ReturnType<typeof deferred>) {
  const out: Record<string, unknown> = {};
  await view.run((win) => {
    const probe = win.document;
    const grid = probe.createElement('div');
    grid.id = 'grid-probe';
    grid.innerHTML = '<button class="grid-card-improve-btn" data-session-id="s1"></button><button class="grid-card-improve-btn" data-session-id="s2"></button>';
    probe.body.appendChild(grid);
  });
  await view.run((win) => call(win, 'initCommandCatalog'));
  await view.run((win) => call(win, 'initPromptImprover'));
  out.init = mainShot(view, log);
  await view.click('#prompt-improver-btn');
  out.opened = mainShot(view, log);
  await view.click('.pi-expand');
  out.expanded = mainShot(view, log);
  await view.click('.pi-improve');
  await view.run(() => improve.answer({ ok: true, text: 'Make the <cart> fast.\nKeep tests green.', ms: 900 }));
  out.result = mainShot(view, log);
  await view.click('.pi-replace');
  out.replaced = mainShot(view, log);
  await view.tick(60);
  out.typed = mainShot(view, log);
  await view.dispatch('body', 'keydown', { key: 'B', code: 'KeyB', shiftKey: true, ctrlKey: true }, 'KeyboardEvent');
  out.byKey = mainShot(view, log);
  await view.keydown('#pi-source', 'Escape');
  out.escaped = mainShot(view, log);
  await view.click('#prompt-improver-btn');
  await view.keydown('#pi-source', 'Enter', { ctrlKey: true });
  await view.run(() => improve.answer({ ok: true, text: 'Second', engine: 'codex', ms: 10 }));
  Reflect.set(must(openSessions.get('s1')).terminal, 'lines', claudeScreen('something else'));
  await view.click('.pi-again');
  await view.run(() => improve.answer({ ok: true, text: 'Third', ms: 20 }));
  out.changedScreen = mainShot(view, log);
  await view.click('.pi-insert');
  out.inserted = mainShot(view, log);
  await view.emit('onPromptImproverApplyRequest', { id: 'r1', sessionId: 's1', cli: 'claude', how: 'replace', readText: 'make it faster', readConfident: true, text: 'X' });
  await view.emit('onPromptImproverApplyRequest', { id: 'r2', sessionId: 'zz', how: 'insert', text: 'Y' });
  await view.emit('onPromptImproverApplyRequest', { id: 'r3', sessionId: 's1', how: 'insert', text: '  ' });
  await view.emit('onPromptImproverApplyRequest', { id: 'r4', sessionId: 's1', how: 'replace', readText: 'something else', readConfident: true, text: 'Z' });
  out.applyRequests = mainShot(view, log);
  sessionBusyState.set('s1', true);
  await view.click('#prompt-improver-btn');
  await view.click('.pi-improve');
  await view.run(() => improve.answer({ ok: true, text: 'Busy one', ms: 1 }));
  out.busy = mainShot(view, log);
  await view.click('.pi-window');
  out.ownWindow = mainShot(view, log);
  app.activeSessionId = 's3';
  await view.run((win) => call(win, 'updatePromptImproverButton'));
  await view.click('#prompt-improver-btn');
  out.shadow = mainShot(view, log);
  await view.click('.pi-cancel');
  await view.emit('onPromptImproverSettingsChanged', { enabled: false });
  out.disabled = mainShot(view, log);
  return out;
}

const MAIN_SCRIPTS = ['icons.js', 'session-config.js', 'utils.js', 'command-catalog-model.js', 'prompt-improver-model.js'];

function mainResults(improve: ReturnType<typeof deferred>) {
  return {
    getCommandCatalogClis: ok(['claude', 'codex']),
    getPromptImproverSettings: ok(settings),
    improvePrompt: improve.call,
    openPromptImproverWindow: ok({ ok: true }),
    cancelPromptImprovement: ok({ ok: true }),
  };
}

test('prompt improver main window React equals legacy', { skip: skip || !fs.existsSync(path.join(import.meta.dirname, 'PromptImproverMain.tsx')), timeout: TIMEOUT }, async () => {
  const log: unknown[][] = [];
  const improve = deferred();
  const { renderPromptImproverMain } = await import('../../../../testing/page-names/views/prompt-improver/PromptImproverMain');
  const globals = mainGlobals(log);
  const react: MainView & { unmount(): Promise<void> } = await renderPromptImproverMain(golden, { page: 'index', scripts: MAIN_SCRIPTS, results: mainResults(improve), time: NOW, globals });
  const restore = pointMainWindow(globals);
  const out = await mainScenario(react, log, improve).finally(restore);
  await react.unmount();
  golden.matchGolden('prompt-improver-main', out, { dir: GOLDENS });
});
