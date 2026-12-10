// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the session dialogs and launch helpers are captured and
// compared with (legacy/dialogs.js: showNewSessionDialog, showResumeSessionDialog,
// showAddProjectDialog, showNewSessionPopover, launchTerminalSession,
// openRawTerminalSession, forkSession, resolveDefaultSessionOptions,
// runtimeLabel): made-up demo data and the steps to drive them, written once
// against an abstract Driver. The legacy capture (dialogs.capture.test.ts)
// runs them on dialogs.js and writes the goldens; the TypeScript and React
// twin (src/renderer/views/dialogs/dialogs.golden.test.tsx) runs the same
// steps and must match them.

export interface DemoProject {
  projectPath: string;
  projectId?: string;
  trackId?: string | null;
}

export interface DemoSession {
  sessionId: string;
  projectPath: string;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  runtime?: string;
  projectId?: string;
  trackId?: string | null;
  type?: string;
}

/** What a scenario asks the driver to call. */
export type Op =
  | { op: 'newSession'; project: DemoProject; runtime?: string; overrides?: Record<string, unknown>; onStart?: boolean }
  | { op: 'resume'; session: DemoSession; resumeWith?: boolean }
  | { op: 'addProject'; onAdded?: boolean | 'not-a-function' }
  | { op: 'popover'; project: DemoProject; anchor?: { top: number; bottom: number; left: number }; viewport?: { width: number; height: number } }
  | { op: 'launchTerminal'; project: DemoProject; show?: boolean; noOptions?: boolean }
  | { op: 'openRaw'; session: DemoSession; show?: boolean; noOptions?: boolean }
  | { op: 'fork'; session: DemoSession; project: DemoProject }
  | { op: 'resolveDefaults'; project: DemoProject }
  | { op: 'runtimeLabel'; runtime?: string | null };

/** The state the page's own scripts keep, which the helpers read and change. */
export interface World {
  /** Every call to a function the dialogs do not define, with its arguments. */
  effects: unknown[];
  openSessions: Map<string, Entry>;
  pendingSessions: Map<string, unknown>;
  sessionMap: Map<string, unknown>;
  cachedProjects: unknown[];
  cachedAllProjects: unknown[];
  entries: Entry[];
  /** Record a call to a function the dialogs do not define. */
  rec(fn: string, ...args: unknown[]): void;
  /** window members to define before the page's scripts run. */
  globals(): Record<string, unknown>;
  /** The state as plain data. */
  state(): unknown;
  /** A terminal entry as createTerminalEntry makes it. */
  makeEntry(sessionId: string): Entry;
}

export interface Entry {
  sessionId: string;
  closed?: boolean;
  writes: string[];
  terminal: { write(text: string): void };
}

const clone = (value: unknown): unknown => JSON.parse(JSON.stringify(value === undefined ? null : value));

export function createWorld(): World {
  const effects: unknown[] = [];
  const rec = (fn: string, ...args: unknown[]) => { effects.push({ fn, args: clone(args) }); };
  const entries: Entry[] = [];
  const world: World = {
    effects,
    rec,
    openSessions: new Map(),
    pendingSessions: new Map(),
    sessionMap: new Map(),
    cachedProjects: [],
    cachedAllProjects: [],
    entries,
    makeEntry(sessionId) {
      const writes: string[] = [];
      const entry: Entry = { sessionId, writes, terminal: { write: text => { writes.push(text); } } };
      entries.push(entry);
      return entry;
    },
    globals() {
      let n = 0;
      return {
        openSessions: world.openSessions,
        pendingSessions: world.pendingSessions,
        sessionMap: world.sessionMap,
        cachedProjects: world.cachedProjects,
        cachedAllProjects: world.cachedAllProjects,
        crypto: { randomUUID: () => `term-${++n}` },
        launchNewSession: (project: unknown, options: unknown) => { rec('launchNewSession', project, options); },
        openSession: (session: unknown, options: unknown) => { rec('openSession', session, options); },
        loadProjects: async () => { rec('loadProjects'); },
        refreshSidebar: (...args: unknown[]) => { rec('refreshSidebar', ...args); },
        pollActiveSessions: () => { rec('pollActiveSessions'); },
        injectPendingIntoTree: (session: unknown) => { rec('injectPendingIntoTree', session); },
        showSession: (sessionId: string) => { rec('showSession', sessionId); },
        persistTerminalSession: (session: unknown) => { rec('persistTerminalSession', session); },
        createTerminalEntry: (session: { sessionId: string }) => { rec('createTerminalEntry', session); return world.makeEntry(session.sessionId); },
        endTerminalReplay: (entry: Entry, result: unknown) => { rec('endTerminalReplay', { sessionId: entry.sessionId, closed: entry.closed }, result); },
        rec,
      };
    },
    state() {
      return clone({
        openSessions: [...world.openSessions.keys()],
        pendingSessions: [...world.pendingSessions.entries()],
        sessionMap: [...world.sessionMap.entries()],
        cachedProjects: world.cachedProjects,
        cachedAllProjects: world.cachedAllProjects,
        entries: entries.map(e => ({ sessionId: e.sessionId, closed: e.closed ?? null, writes: e.writes })),
      });
    },
  };
  return world;
}

/** What a scenario drives: the same calls on the legacy page and on the React twin. */
export interface Driver {
  world: World;
  /** Call a function under test; its outcome (value or rejection) is in the result list. */
  call(op: Op): Promise<void>;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  keydown(selector: string, key: string, mods?: { ctrlKey?: boolean; metaKey?: boolean }): Promise<void>;
  dispatch(selector: string, type: string): Promise<void>;
  /** Move the fake clock. */
  tick(ms: number): Promise<void>;
  settle(): Promise<void>;
  /** Change what a window.api method answers from now on. */
  setResult(method: string, result: unknown): void;
  /** Make a page function go away (a `typeof f === 'function'` guard then fails). */
  removeGlobal(name: string): void;
  /** Record the dialogs' HTML, api calls, effects and the world since the last snap, the focused element. */
  snap(label: string): void;
}

export interface Scenario {
  /** Canned answers of window.api. */
  results?: Record<string, unknown>;
  run: (d: Driver) => Promise<void>;
}

/** The step record both sides build. */
export function stepOf(label: string, parts: {
  overlayHtml: string[]; addProjectHtml: string[]; popoverHtml: string[];
  calls: unknown[]; effects: unknown[]; world: unknown; focus: string | null;
}) {
  const [formHtml] = normalizeIds(parts.overlayHtml.join('\n'));
  return {
    label,
    overlayHtml: parts.overlayHtml.length ? formHtml : null,
    overlays: parts.overlayHtml.length,
    addProjectHtml: parts.addProjectHtml.length ? parts.addProjectHtml.join('\n') : null,
    addProjectOverlays: parts.addProjectHtml.length,
    popoverHtml: parts.popoverHtml.length ? parts.popoverHtml.join('\n') : null,
    popovers: parts.popoverHtml.length,
    calls: parts.calls,
    effects: parts.effects,
    world: parts.world,
    focus: parts.focus,
  };
}

/** Numbers the uid of the form's field ids by first appearance. */
export function normalizeIds(...texts: string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map(text => text.replace(/session-config-(\d+)-/g, (_all, uid: string) => {
    if (!seen.has(uid)) seen.set(uid, seen.size + 1);
    return `session-config-#${seen.get(uid)}-`;
  }));
}

export const PROJECT: DemoProject = { projectPath: '/work/demo/shop' };
export const TRACK_PROJECT: DemoProject = { projectPath: '/work/demo/shop', projectId: 'p1', trackId: 't1' };
export const TAG_PROJECT: DemoProject = { projectPath: '/work/<demo> & "co"/it\'s' };
const SESSION: DemoSession = { sessionId: 'abcdef123456', projectPath: '/work/demo/shop', name: 'Daily <check> & "go"' };

const EFFECTIVE = { permissionMode: 'plan', model: 'opus', chrome: true, addDirs: '/work/demo/docs', codexSandbox: 'workspace-write', hiddenProjects: ['/x'] };
const settings = (value: unknown) => ({ getEffectiveSettings: () => Promise.resolve(value) });
const HARNESSES = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Co<dex> & "x"', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];
const harnesses = (list: unknown) => ({ getHarnesses: () => Promise.resolve(list) });

let releaseHarnesses: (value: unknown) => void = () => {};

const FIELD = (key: string) => `[data-config-field="${key}"]`;
const MORE = '.session-config-more-toggle';
const START = '.new-session-start-btn';
const CANCEL = '.new-session-cancel-btn';
const BODY = 'body';

export const SCENARIOS: Record<string, Scenario> = {
  // ---- New session dialog ----
  'new-claude-start': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      d.snap('open');
      await d.click('[data-permission="acceptEdits"]');
      await d.click(START);
      d.snap('started');
    },
  },
  'new-codex-cancel': {
    results: settings({ codexSandbox: 'read-only' }),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT, runtime: 'codex' });
      d.snap('open');
      await d.click(CANCEL);
      d.snap('cancelled');
      await d.keydown(BODY, 'Escape');
      await d.keydown(BODY, 'Enter', { ctrlKey: true });
      d.snap('keys-after-close-do-nothing');
    },
  },
  'new-opencode-title': {
    results: settings(undefined),
    async run(d) {
      await d.call({ op: 'newSession', project: TAG_PROJECT, runtime: 'opencode' });
      d.snap('open');
      await d.click(START);
      d.snap('started');
    },
  },
  'new-unknown-runtime-title': {
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT, runtime: 'future-cli' });
      d.snap('open');
    },
  },
  'new-on-start-callback': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: TRACK_PROJECT, runtime: 'claude', overrides: { model: 'sonnet', worktree: true }, onStart: true });
      d.snap('open-with-overrides');
      await d.keydown(BODY, 'Enter', { metaKey: true });
      d.snap('started-by-meta-enter');
    },
  },
  'new-escape-closes': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      await d.keydown(BODY, 'a');
      await d.keydown(BODY, 'Enter');
      d.snap('other-keys-keep-open');
      await d.keydown(BODY, 'Escape');
      d.snap('escaped');
    },
  },
  'new-ctrl-enter-starts': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      await d.click(MORE);
      await d.input(`${FIELD('model')} input`, 'haiku');
      await d.keydown(`${FIELD('model')} input`, 'Enter', { ctrlKey: true });
      d.snap('started-by-ctrl-enter');
    },
  },
  'new-error-then-fixed': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      await d.click(MORE);
      await d.input(`${FIELD('allowedTools')} input`, 'bad\u0001tool');
      await d.click(START);
      d.snap('error-shown');
      await d.input(`${FIELD('allowedTools')} input`, 'Read');
      await d.click(START);
      d.snap('started');
    },
  },
  'new-backdrop-click-keeps-open': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT });
      await d.click('.new-session-overlay');
      await d.click('.new-session-dialog');
      d.snap('still-open');
    },
  },
  'new-invalid-overrides-rejects': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT, overrides: { bogus: true } });
      d.snap('nothing-opened');
    },
  },
  'new-two-dialogs': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'newSession', project: PROJECT, runtime: 'claude' });
      await d.call({ op: 'newSession', project: PROJECT, runtime: 'codex' });
      d.snap('both-open');
      await d.keydown(BODY, 'Escape');
      d.snap('both-closed');
    },
  },

  // ---- Resume dialog ----
  'resume-claude-default-callback': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION });
      d.snap('open');
      await d.click(START);
      d.snap('resumed');
    },
  },
  'resume-codex-callback': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: { ...SESSION, runtime: 'codex', name: null, aiTitle: 'Nightly <run>' }, resumeWith: true });
      d.snap('open');
      await d.click(START);
      d.snap('resumed');
    },
  },
  'resume-title-fallbacks': {
    results: settings(undefined),
    async run(d) {
      await d.call({ op: 'resume', session: { ...SESSION, name: null, summary: 'A summary' } });
      d.snap('summary');
      await d.click(CANCEL);
      await d.call({ op: 'resume', session: { ...SESSION, name: null, summary: null } });
      d.snap('id-slice');
      await d.click(CANCEL);
      d.snap('closed');
    },
  },
  'resume-enter-on-page-resumes': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.keydown(BODY, 'a');
      d.snap('other-key');
      await d.keydown(BODY, 'Enter');
      d.snap('resumed-by-enter');
    },
  },
  'resume-enter-in-fields-ignored': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.click(MORE);
      await d.keydown(`${FIELD('model')} input`, 'Enter');
      await d.keydown(`${FIELD('effort')} select`, 'Enter');
      await d.keydown(`${FIELD('appendSystemPrompt')} textarea`, 'Enter');
      d.snap('enter-in-controls-does-nothing');
      await d.keydown(`${FIELD('appendSystemPrompt')} textarea`, 'Enter', { metaKey: true });
      d.snap('meta-enter-resumes');
    },
  },
  'resume-enter-on-button-resumes': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.keydown(CANCEL, 'Enter');
      d.snap('resumed-by-enter-on-button');
    },
  },
  'resume-escape-and-cancel': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.keydown(BODY, 'Escape');
      d.snap('escaped');
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.click(CANCEL);
      d.snap('cancelled');
      await d.keydown(BODY, 'Enter');
      d.snap('enter-after-close');
    },
  },
  'resume-error-then-fixed': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'resume', session: SESSION, resumeWith: true });
      await d.click(MORE);
      await d.input(`${FIELD('model')} input`, 'bad\u0002model');
      await d.click(START);
      d.snap('error-shown');
      await d.input(`${FIELD('model')} input`, 'ok');
      await d.keydown(BODY, 'Enter', { ctrlKey: true });
      d.snap('resumed');
    },
  },

  // ---- Add folder dialog ----
  'add-open': {
    async run(d) {
      await d.call({ op: 'addProject' });
      d.snap('open');
      await d.click('.add-project-cancel-btn');
      d.snap('cancelled');
    },
  },
  'add-empty-then-added': {
    results: { addProject: () => Promise.resolve({}) },
    async run(d) {
      await d.call({ op: 'addProject', onAdded: true });
      await d.click('.add-project-add-btn');
      d.snap('empty-error');
      await d.input('#add-project-path', '   ');
      await d.click('.add-project-add-btn');
      d.snap('blank-error');
      await d.input('#add-project-path', '  /work/demo/shop  ');
      await d.click('.add-project-add-btn');
      d.snap('added');
    },
  },
  'add-api-error-then-retry': {
    results: { addProject: () => Promise.resolve({ error: 'Not a folder <x> & "y"' }) },
    async run(d) {
      await d.call({ op: 'addProject', onAdded: true });
      await d.input('#add-project-path', '/work/demo/missing');
      await d.click('.add-project-add-btn');
      d.snap('api-error');
      d.setResult('addProject', () => Promise.resolve({ projectPath: '/work/demo/normalized' }));
      await d.click('.add-project-add-btn');
      d.snap('added-with-normalized-path');
    },
  },
  'add-without-callback': {
    results: { addProject: () => Promise.resolve({ projectPath: '/work/demo/x' }) },
    async run(d) {
      await d.call({ op: 'addProject' });
      await d.input('#add-project-path', '/work/demo/x');
      await d.click('.add-project-add-btn');
      d.snap('added');
      await d.call({ op: 'addProject', onAdded: 'not-a-function' });
      await d.input('#add-project-path', '/work/demo/x');
      await d.click('.add-project-add-btn');
      d.snap('added-callback-not-a-function');
    },
  },
  'add-browse': {
    results: { browseFolder: () => Promise.resolve('/work/demo/picked') },
    async run(d) {
      await d.call({ op: 'addProject', onAdded: true });
      await d.input('#add-project-path', '/work/demo/typed');
      d.setResult('browseFolder', () => Promise.resolve(null));
      await d.click('.add-project-browse-btn');
      d.snap('browse-cancelled-keeps-text');
      d.setResult('browseFolder', () => Promise.resolve('/work/demo/picked'));
      await d.click('.add-project-browse-btn');
      d.snap('browse-picked');
    },
  },
  'add-keys': {
    results: { addProject: () => Promise.resolve({}) },
    async run(d) {
      await d.call({ op: 'addProject', onAdded: true });
      await d.keydown('#add-project-path', 'a');
      d.snap('other-key-nothing');
      await d.keydown('#add-project-path', 'Enter');
      d.snap('enter-with-empty-path');
      await d.input('#add-project-path', '/work/demo/shop');
      await d.keydown('#add-project-path', 'Enter');
      d.snap('enter-adds');
      await d.call({ op: 'addProject' });
      await d.keydown(BODY, 'Escape');
      d.snap('escape-closes');
      await d.keydown(BODY, 'Enter');
      d.snap('enter-after-close');
    },
  },
  'add-backdrop-click-keeps-open': {
    async run(d) {
      await d.call({ op: 'addProject' });
      await d.click('.add-project-overlay');
      d.snap('still-open');
    },
  },

  // ---- New session popover ----
  'popover-claude-until-answered': {
    results: { getHarnesses: () => new Promise(() => {}) },
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('open-claude-only');
    },
  },
  'popover-harness-list': {
    results: { ...harnesses(HARNESSES), ...settings(EFFECTIVE) },
    async run(d) {
      await d.call({ op: 'popover', project: TRACK_PROJECT });
      d.snap('open');
      await d.click('.popover-option-codex');
      d.snap('launched-codex');
    },
  },
  'popover-configure': {
    results: { ...harnesses(HARNESSES), ...settings(EFFECTIVE) },
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      await d.click('.popover-option-codex:nth-of-type(4)');
      d.snap('configure-opens-dialog');
    },
  },
  'popover-terminal': {
    results: { ...harnesses(HARNESSES), openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      await d.call({ op: 'popover', project: TRACK_PROJECT });
      await d.click('.popover-option-terminal');
      d.snap('terminal-launched');
    },
  },
  'popover-harness-failures': {
    results: { getHarnesses: () => Promise.reject(new Error('offline')) },
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('rejected-keeps-claude');
      d.setResult('getHarnesses', () => Promise.resolve([]));
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('empty-list');
      d.setResult('getHarnesses', () => Promise.resolve([{ id: 'codex', label: 'Codex', enabled: false }]));
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('none-enabled');
      d.setResult('getHarnesses', () => Promise.resolve(null));
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('null-list');
    },
  },
  'popover-replaces-existing': {
    results: harnesses(HARNESSES),
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      await d.call({ op: 'popover', project: TRACK_PROJECT });
      d.snap('one-popover');
    },
  },
  'popover-click-outside': {
    results: harnesses(HARNESSES),
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      await d.dispatch(BODY, 'mousedown');
      d.snap('mousedown-before-listener-keeps-open');
      await d.tick(0);
      await d.dispatch('.new-session-popover', 'mousedown');
      await d.dispatch('#anchor', 'mousedown');
      d.snap('inside-and-anchor-keep-open');
      await d.dispatch(BODY, 'mousedown');
      d.snap('outside-closes');
      await d.dispatch(BODY, 'mousedown');
      d.snap('listener-gone');
    },
  },
  'popover-closed-before-answer': {
    results: { getHarnesses: () => new Promise((resolve) => { releaseHarnesses = resolve; }) },
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('open-claude-only');
      await d.tick(0);
      await d.dispatch(BODY, 'mousedown');
      releaseHarnesses(HARNESSES);
      await d.settle();
      d.snap('closed-stays-closed');
    },
  },
  'popover-position-below': {
    results: harnesses(HARNESSES),
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT, anchor: { top: 100, bottom: 130, left: 50 }, viewport: { width: 800, height: 600 } });
      d.snap('below-anchor');
    },
  },
  'popover-position-above-and-clamped': {
    results: harnesses(HARNESSES),
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT, anchor: { top: 500, bottom: 530, left: 780 }, viewport: { width: 800, height: 600 } });
      d.snap('above-anchor-left-clamped');
      await d.dispatch(BODY, 'mousedown');
      await d.call({ op: 'popover', project: PROJECT, anchor: { top: 10, bottom: 40, left: -30 }, viewport: { width: 800, height: 600 } });
      d.snap('left-not-negative');
    },
  },

  // ---- Launch helpers ----
  'launch-terminal-new-project': {
    results: { openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      await d.call({ op: 'launchTerminal', project: PROJECT });
      d.snap('launched');
    },
  },
  'launch-terminal-known-project-with-track': {
    results: { openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      const known = { folder: '-work-demo-shop', projectPath: '/work/demo/shop', sessions: [{ sessionId: 'old' }] };
      d.world.cachedProjects.push(known);
      d.world.cachedAllProjects.push({ ...known, sessions: [{ sessionId: 'old' }] });
      await d.call({ op: 'launchTerminal', project: TRACK_PROJECT, show: false });
      d.snap('launched-hidden');
      await d.call({ op: 'launchTerminal', project: { projectPath: '/work/demo/shop', projectId: 'p2' } });
      d.snap('launched-second');
    },
  },
  'launch-terminal-fails': {
    results: { openTerminal: () => Promise.resolve({ ok: false, error: 'no shell' }) },
    async run(d) {
      await d.call({ op: 'launchTerminal', project: PROJECT });
      d.snap('failed');
    },
  },
  'launch-terminal-without-optional-hooks': {
    results: { openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      d.removeGlobal('injectPendingIntoTree');
      d.removeGlobal('endTerminalReplay');
      await d.call({ op: 'launchTerminal', project: PROJECT });
      d.snap('launched');
    },
  },
  'open-raw-existing-entry': {
    results: { openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      d.world.openSessions.set('T1', d.world.makeEntry('T1'));
      await d.call({ op: 'openRaw', session: { sessionId: 'T1', projectPath: '/work/demo/shop', projectId: 'p1', trackId: 't1', type: 'terminal' } });
      d.snap('reattached');
      await d.call({ op: 'openRaw', session: { sessionId: 'T2', projectPath: '/work/demo/shop', type: 'terminal' }, show: false });
      d.snap('new-entry-not-shown');
      await d.call({ op: 'openRaw', session: { sessionId: 'T3', projectPath: '/work/demo/shop', type: 'terminal' }, noOptions: true });
      d.snap('default-options-show');
    },
  },
  'open-raw-error': {
    results: { openTerminal: () => Promise.resolve({ ok: false, error: 'pty gone' }) },
    async run(d) {
      await d.call({ op: 'openRaw', session: { sessionId: 'T1', projectPath: '/work/demo/shop', type: 'terminal' } });
      d.snap('failed');
    },
  },
  'fork-session': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'fork', session: { sessionId: 'S1', projectPath: '/work/demo/shop', runtime: 'codex' }, project: TRACK_PROJECT });
      await d.call({ op: 'fork', session: { sessionId: 'S2', projectPath: '/work/demo/shop' }, project: PROJECT });
      d.snap('forked');
    },
  },
  'resolve-defaults': {
    results: settings({ permissionMode: null, chrome: false, addDirs: '', codexModel: 'm', opencodeEffort: 'high', unrelated: 1, hiddenProjects: [] }),
    async run(d) {
      await d.call({ op: 'resolveDefaults', project: PROJECT });
      d.setResult('getEffectiveSettings', () => Promise.resolve(null));
      await d.call({ op: 'resolveDefaults', project: PROJECT });
      d.setResult('getEffectiveSettings', () => Promise.resolve({}));
      await d.call({ op: 'resolveDefaults', project: PROJECT });
      d.snap('done');
    },
  },
  'runtime-labels': {
    async run(d) {
      for (const runtime of ['claude', 'codex', 'opencode', 'future-cli', undefined, null, '']) {
        await d.call({ op: 'runtimeLabel', runtime });
      }
      d.snap('done');
    },
  },
};

/** The layout jsdom does not have: a popover is 200 by 120, everything else has no size. */
export function installLayout(win: Window & typeof globalThis): void {
  const proto = win.HTMLElement.prototype;
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.classList.contains('new-session-popover') ? 120 : 0; } });
  Object.defineProperty(proto, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return this.classList.contains('new-session-popover') ? 200 : 0; } });
}

/** Put the popover's anchor and the window size where the scenario says. */
export function placeAnchor(win: Window & typeof globalThis, op: Extract<Op, { op: 'popover' }>): HTMLElement {
  const anchor = win.document.querySelector('#anchor') as HTMLElement;
  const rect = op.anchor || { top: 0, bottom: 0, left: 0 };
  anchor.getBoundingClientRect = () => ({ ...rect, right: rect.left, width: 0, height: rect.bottom - rect.top, x: rect.left, y: rect.top, toJSON: () => ({}) });
  const view = op.viewport || { width: 1024, height: 768 };
  Object.defineProperty(win, 'innerWidth', { configurable: true, value: view.width });
  Object.defineProperty(win, 'innerHeight', { configurable: true, value: view.height });
  return anchor;
}

/** An outcome as the scenario's result list keeps it. */
export async function outcomeOf(run: () => unknown): Promise<unknown> {
  try { return { value: clone(await run()) }; } catch (error) { return { rejected: (error as Error).message }; }
}
