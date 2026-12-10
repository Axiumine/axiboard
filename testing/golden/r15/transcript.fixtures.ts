// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the message viewer (legacy message-search.js, jsonl-viewer.js)
// and the stopped session panel (legacy stopped-session.js) are captured and
// compared with: made-up demo data and the steps to drive the page's functions
// and its elements, written once. The legacy capture
// (transcript.capture.test.ts) runs them on the classic scripts and writes the
// goldens; the TypeScript and React twin (src/renderer/views/transcript,
// src/renderer/views/stopped-session) runs the same steps and must match them.
/// <reference lib="dom" />

type Win = Window & typeof globalThis & Record<string, unknown>;

/** What the harness env gives (testing/golden/env.js, with the interactions). */
export interface Env {
  window: Win;
  document: Document;
  fake: { take(): unknown[]; setResult(method: string, result: unknown): void };
  console: unknown[];
  click(selector: string | Element): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: object): Promise<unknown>;
  dispatch(selector: string | Element, type: string, init?: object, ctor?: string): Promise<unknown>;
  tick(ms: number): Promise<unknown>;
  run(fn: (window: Win) => unknown): Promise<unknown>;
  html(selector: string): string;
  settle(): Promise<void>;
}

export interface Helpers {
  env: Env;
  /** A page function by its global name; awaited. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  /** Start a call without waiting for it (a Promise to await later). */
  start(name: string, ...args: unknown[]): Promise<unknown>;
  /** Record the viewer's HTML, the api calls, the page's log, the scroll and what the page told since the last snap. */
  snap(label: string, extra?: unknown): void;
  /** Record a value. */
  record(label: string, value: unknown): void;
  /** Read a lexical global of the page. */
  global(name: string): unknown;
  /** Set what the page's api answers. */
  answer(method: string, result: unknown): void;
}

export interface Scenario {
  results?: Record<string, unknown>;
  run: (h: Helpers) => Promise<void>;
}

// --- The page: what app.js, projects-view.js and the others give the scripts ---

/**
 * A classic script run in the page before the scripts: the lexical globals and
 * the functions the viewer calls (app.js, projects-view.js, utils.js...), as
 * recording stand-ins, and the browser features jsdom has not (CSS highlights,
 * scrolling, layout).
 */
export const PAGE_STUBS = `
var __log = [];
const jsonlViewer = document.getElementById('jsonl-viewer');
const jsonlViewerTitle = document.getElementById('jsonl-viewer-title');
const jsonlViewerSessionId = document.getElementById('jsonl-viewer-session-id');
const jsonlViewerBody = document.getElementById('jsonl-viewer-body');
const placeholder = document.getElementById('placeholder');
const terminalArea = document.getElementById('terminal-area');
const openSessions = new Map();
const sessionMap = new Map();
const activePtyIds = new Set();
let activeSessionId = null;
var __openResult;
var __openThrows = false;
var __unarchiveOk = true;

function setActiveSession(id) { activeSessionId = id; __log.push(['setActiveSession', id]); }
function hideAllViewers() { __log.push(['hideAllViewers']); }
function clearNotifications(id) { __log.push(['clearNotifications', id]); }
function onMessagesShown(session) { __log.push(['onMessagesShown', session.sessionId]); }
function leaveTaskLogView() { __log.push(['leaveTaskLogView']); }
function cliCanFork(runtime) { return runtime !== 'opencode'; }
async function openSession(session, options) {
  __log.push(['openSession', session.sessionId, options === undefined ? null : options]);
  if (__openThrows) throw new Error('open failed');
  return __openResult;
}
async function unarchiveSession(session) {
  __log.push(['unarchiveSession', session.sessionId]);
  if (__unarchiveOk) session.archived = 0;
  return __unarchiveOk;
}
function showResumeSessionDialog(session, resume) {
  __log.push(['showResumeSessionDialog', session.sessionId]);
  return resume(session, { model: 'demo-model' });
}
function forkSessionInPlace(session) { __log.push(['forkSessionInPlace', session.sessionId]); }

// utils.js
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// jsdom has no layout: a body that scrolls, 100px a message.
Object.defineProperty(jsonlViewerBody, 'scrollTop', { value: 0, writable: true, configurable: true });
Object.defineProperty(jsonlViewerBody, 'scrollHeight', { get() { return this.children.length * 100; }, configurable: true });
jsonlViewer.getClientRects = () => (jsonlViewer.style.display === 'none' ? [] : [{}]);
Element.prototype.scrollBy = function (options) { __log.push(['scrollBy', options.top, options.behavior]); };
Element.prototype.setPointerCapture = function (id) { __log.push(['setPointerCapture', this.id, id === undefined ? null : id]); };
Range.prototype.getBoundingClientRect = function () { return { top: 10, left: 0, width: 0, height: 0 }; };
window.CSS = { highlights: new Map() };
window.Highlight = class Highlight {
  constructor(...ranges) { this.ranges = new Set(ranges); }
  add(range) { this.ranges.add(range); }
};
var __highlights = () => Object.fromEntries([...window.CSS.highlights].map(([name, h]) => [name, [...h.ranges].map(r => r.toString())]));
`;

/** The page's lexical globals the TypeScript twin reads by bare name (renderReact's `lexical`). */
export const PAGE_LEXICAL = [
  'sessionMap', 'openSessions', 'activeSessionId', 'activePtyIds',
  'jsonlViewer', 'jsonlViewerTitle', 'jsonlViewerSessionId', 'jsonlViewerBody', 'placeholder', 'terminalArea',
];

/** The page's scripts the legacy side loads, in tag order. */
export const LEGACY_SCRIPTS = ['earlier-messages.js', 'message-search.js', 'jsonl-viewer.js', 'stopped-session.js'];

export const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

// --- Demo data ---

const TS = '2026-01-01T10:20:30.000Z';
const SESSION = { sessionId: 's1', name: 'Retry the sync job', projectPath: '/work/demo', runtime: 'claude' };
const SESSION2 = { sessionId: 's2', name: '', aiTitle: 'Second one', projectPath: '/work/demo', runtime: 'claude' };
const PNG = 'iVBORw0KGgo=';

const entry = (type: string, content: unknown, extra: object = {}) => ({ type, message: { content }, timestamp: TS, ...extra });

/** A little of everything a transcript holds. */
export const RICH_ENTRIES: unknown[] = [
  entry('user', 'Please add a retry to the <sync> job.\nKeep it small.'),
  entry('assistant', [
    { type: 'thinking', thinking: 'The retry should back off.\nTwo tries is enough.' },
    { type: 'text', text: 'I will read **the job** first. Use `retry()` here: <note>not html</note>\n\n```js\nconst a = "<b>";\n```' },
    { type: 'tool_use', id: 't-read', name: 'Read', input: { file_path: '/home/demo/app/src/jobs/sync.js', offset: 10, limit: 20 } },
    { type: 'tool_use', id: 't-read2', name: 'Read', input: { file_path: 'README.md', offset: 5 } },
    { type: 'tool_use', id: 't-edit', name: 'Edit', input: { file_path: '/home/demo/app/src/jobs/sync.js', old_string: 'run()\nend', new_string: 'retry(run)\n<end>' } },
    { type: 'tool_use', id: 't-write', name: 'Write', input: { file_path: '/home/demo/app/notes.txt', content: 'one\ntwo\nthree' } },
    { type: 'tool_use', id: 't-write-empty', name: 'Write', input: { file_path: '/home/demo/app/empty.txt', content: '' } },
    { type: 'tool_use', id: 't-bash', name: 'Bash', input: { command: 'npm test -- --run <suite>' } },
    { type: 'tool_use', id: 't-grep', name: 'Grep', input: { pattern: 'retry', path: '/home/demo/app/src' } },
    { type: 'tool_use', id: 't-grep2', name: 'Grep', input: { pattern: 'a&b' } },
    { type: 'tool_use', id: 't-glob', name: 'Glob', input: { pattern: '**/*.ts' } },
    { type: 'tool_use', id: 't-agent', name: 'Agent', input: { description: 'Survey the jobs', subagent_type: 'explorer' } },
    { type: 'tool_use', id: 't-agent2', name: 'Agent', input: { description: 'Plain' } },
  ], { timestamp: TS }),
  entry('user', [
    { type: 'tool_result', tool_use_id: 't-read', content: 'line one\nline two' },
    { type: 'tool_result', tool_use_id: 't-edit', content: [{ type: 'text', text: 'The file was edited.' }] },
    { type: 'tool_result', tool_use_id: 't-bash', content: `ok\n{"type":"image","source":{"type":"base64","media_type":"image/png","data":"${PNG}"}}` },
    { type: 'tool_result', tool_use_id: 't-grep', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/webp', data: PNG } }, { type: 'text', text: 'two matches' }, { type: 'other', text: 'x' }] },
    { type: 'tool_result', tool_use_id: 't-glob', content: { files: ['a.ts', 'b.ts'] } },
    { type: 'tool_result', tool_use_id: 't-agent', output: 'Found three jobs.' },
    { type: 'tool_result', tool_use_id: 't-write', content: '' },
    { type: 'tool_result', tool_use_id: 'orphan-1', content: 'A result without its call' },
  ]),
  entry('assistant', [
    { type: 'tool_use', id: 'm1', name: 'mcp__browser__computer', input: { action: 'click', x: 10, y: 20 } },
    { type: 'tool_use', id: 'm2', name: 'mcp__browser__computer', input: { action: 'click', selector: '#go <now>' } },
    { type: 'tool_use', id: 'm3', name: 'mcp__browser__computer', input: { action: 'type', text: 'x'.repeat(100) } },
    { type: 'tool_use', id: 'm4', name: 'mcp__browser__computer', input: { action: 'key', key: 'Enter' } },
    { type: 'tool_use', id: 'm5', name: 'mcp__browser__computer', input: { action: 'navigate', url: 'https://example.test/' + 'a'.repeat(90) } },
    { type: 'tool_use', id: 'm6', name: 'mcp__browser__computer', input: { action: 'scroll', deltaY: 5 } },
    { type: 'tool_use', id: 'm7', name: 'mcp__browser__computer', input: { action: 'scroll', direction: 'left' } },
    { type: 'tool_use', id: 'm8', name: 'mcp__browser__computer', input: { action: 'javascript_exec', text: 'document.title' } },
    { type: 'tool_use', id: 'm9', name: 'mcp__browser__computer', input: { action: 'screenshot' } },
    { type: 'tool_use', id: 'm10', name: 'mcp__browser__computer', input: { action: 'wiggle' } },
    { type: 'tool_use', id: 'x1', name: 'Mystery', input: { a: 1, nested: { b: [1, 2] } } },
    { type: 'tool_use', id: 'x2', name: 'Edit', input: { file_path: '/home/demo/x.js', old_string: 5, new_string: 6 } },
    { type: 'tool_use', name: 'NoInput' },
    { type: 'tool_use', id: 'x3' },
  ]),
  entry('user', [{ type: 'tool_result', tool_use_id: 'm9', content: [{ type: 'image', source: { type: 'base64', data: PNG } }] }]),
  entry('assistant', [{ type: 'text', text: '[Image: source: /tmp/demo shot.png]' }, { type: 'text', text: '   ' }, { type: 'text', text: '' }, { type: 'unknown_block' }]),
  // A local command, in separate entries.
  entry('user', '<local-command-caveat>Caveat: these were run by the user.</local-command-caveat>'),
  entry('user', '<bash-input>ls -la</bash-input>'),
  entry('user', '<bash-stdout>a.txt\nb.txt</bash-stdout><bash-stderr>warning</bash-stderr>'),
  // One that never gets its input.
  entry('user', '<local-command-caveat>Alone</local-command-caveat>'),
  entry('user', 'Thanks.'),
  // A local command inside one entry.
  entry('user', [{ type: 'text', text: '<bash-input>pwd</bash-input>' }, { type: 'text', text: '<bash-stdout>/work/demo</bash-stdout>' }, { type: 'text', text: 'after' }]),
  entry('user', [{ type: 'text', text: '<bash-input>exit 1</bash-input>' }]),
  { type: 'message', role: 'assistant', content: 'A bare message entry.', timestamp: TS },
  { type: 'message', role: 'user', content: [{ type: 'text', text: 'And a user one.' }] },
  { type: 'message', role: 'system', content: 'ignored' },
  { type: 'custom-title', customTitle: 'Retry <the> job' },
  { type: 'custom-title' },
  { type: 'system', subtype: 'turn_duration', durationMs: 450, timestamp: TS },
  { type: 'system', subtype: 'turn_duration', durationMs: 12500 },
  { type: 'system', subtype: 'local_command', content: '<command-name>/compact</command-name>', timestamp: TS },
  { type: 'system', subtype: 'local_command', content: 'plain content' },
  { type: 'system', subtype: 'local_command' },
  { type: 'system', subtype: 'other' },
  { type: 'progress', data: { type: 'bash_progress', elapsedTimeSeconds: 3, totalLines: 4, output: 'partial', fullOutput: 'the whole output\nof the command' } },
  { type: 'progress', data: { type: 'bash_progress' } },
  { type: 'progress', data: { type: 'hook_progress' } },
  { type: 'progress', data: null },
  { type: 'summary', summary: 'skipped' },
  { type: 'user' },
  { type: 'user', message: { content: [] } },
  { type: 'user', message: { content: { not: 'an array' } } },
  { type: 'assistant', message: { content: [{ type: 'text', text: '' }] } },
];

/** Entries a search finds things in, one of them inside a collapsed section. */
export const SEARCH_ENTRIES: unknown[] = [
  entry('user', 'Add a retry to the job. Retry twice.'),
  entry('assistant', [
    { type: 'thinking', thinking: 'A retry with backoff is the plan.' },
    { type: 'text', text: 'Done: the **retry** is in. <code>retry</code>' },
    { type: 'tool_use', id: 'r1', name: 'Bash', input: { command: 'npm test retry' } },
  ]),
  entry('user', [{ type: 'tool_result', tool_use_id: 'r1', content: 'retry ok' }]),
  entry('assistant', 'Nothing here but the R and the E.'),
];

// --- A helper ---

const deferred = () => {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<unknown>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const MARKED = `window.marked = { parse: text => '<p>' + text.replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>') + '</p>' };`;

/** Plays a scenario on an env whose page has the stubs and the functions installed; returns what the goldens keep. */
export async function playScenario(
  env: Env,
  scenario: Scenario,
  normalize: (element: unknown) => string,
): Promise<unknown[]> {
  const steps: unknown[] = [];
  const win = env.window;
  const log = () => (win.__log as unknown[]).splice(0);
  const body = () => env.document.getElementById('jsonl-viewer-body') as HTMLElement;
  const h: Helpers = {
    env,
    async call(name, ...args) {
      const fn = win[name];
      if (typeof fn !== 'function') throw new Error(`fixtures: the page has no ${name}`);
      return await (fn as (...a: unknown[]) => unknown)(...args);
    },
    start(name, ...args) {
      const fn = win[name];
      if (typeof fn !== 'function') throw new Error(`fixtures: the page has no ${name}`);
      return Promise.resolve((fn as (...a: unknown[]) => unknown)(...args));
    },
    snap(label, extra) {
      const active = env.document.activeElement as HTMLElement | null;
      const overlay = env.document.body.querySelector(':scope > .jsonl-screenshot-fullscreen');
      steps.push({
        label,
        html: normalize(env.document.getElementById('jsonl-viewer')),
        overlays: overlay ? normalize(overlay) : null,
        calls: env.fake.take(),
        log: log(),
        highlights: (win.__highlights as () => unknown)(),
        viewer: (env.document.getElementById('jsonl-viewer') as HTMLElement).style.display,
        scrollTop: body().scrollTop,
        focus: active && active !== env.document.body ? (active.id || active.className) : null,
        console: env.console.splice(0),
        extra: extra ?? null,
      });
    },
    record(label, value) { steps.push({ label, value: JSON.parse(JSON.stringify(value ?? null)) }); },
    global(name) { return (win as unknown as { eval(code: string): unknown }).eval(`typeof ${name} === 'undefined' ? undefined : ${name}`); },
    answer(method, result) { env.fake.setResult(method, result); },
  };
  (win as unknown as { eval(code: string): unknown }).eval(MARKED);
  await scenario.run(h);
  await env.settle();
  steps.push({ label: 'end', calls: env.fake.take(), log: log(), console: env.console.splice(0) });
  return steps;
}

const asWin = (env: Env) => env.window as unknown as { eval(code: string): unknown };

/** Runs code in the page. */
const inPage = (env: Env, code: string) => asWin(env).eval(code);

const sessionRow = (env: Env, id: string) => {
  const row = env.document.createElement('div');
  row.className = 'session-item';
  row.dataset.sessionId = id;
  env.document.body.appendChild(row);
  return row;
};

const typeInSearch = async (h: Helpers, text: string) => {
  await h.env.input('.message-search-bar input', text);
  await h.env.tick(100);
};
const press = (h: Helpers, key: string, init: object = {}) => h.env.keydown('.message-search-bar input', key, init);
const find = (h: Helpers, init: object = {}) => h.env.keydown('#jsonl-viewer-body', 'f', { ctrlKey: true, ...init });

const stopped = (extra: object = {}) => ({ ...SESSION, ...extra });

/** A tail of `n` plain entries, with `earlier` more before them. */
const tail = (n: number, earlier: number, before = 7) => ({
  entries: Array.from({ length: n }, (_, i) => entry(i % 2 ? 'assistant' : 'user', `Message ${i + 1}`)),
  before,
  earlier,
});

export const SCENARIOS: Record<string, () => Scenario> = {
  // --- The viewer ---

  'transcript-rich': () => ({
    results: { readSessionJsonl: { entries: RICH_ENTRIES } },
    async run(h) {
      const { env } = h;
      sessionRow(env, 's1');
      sessionRow(env, 's2').classList.add('active');
      await h.call('showJsonlViewer', SESSION);
      h.snap('shown');
      await env.click('.jsonl-toggle');
      h.snap('first toggle opened');
      await env.click('.jsonl-toggle');
      h.snap('first toggle closed');
      const thinking = env.document.querySelectorAll('.jsonl-toggle')[1] as HTMLElement;
      await env.click(thinking);
      await env.click('.jsonl-clickable-img');
      h.snap('image opened');
      await env.click('.jsonl-screenshot-fullscreen');
      h.snap('overlay closed');
      await env.click('.jsonl-tool-content .jsonl-tool-screenshot');
      h.snap('result image opened');
      await env.click('.jsonl-screenshot-fullscreen');
      h.record('scroll', { top: body(env).scrollTop });
      h.record('state', {
        request: h.global('jsonlSearch'),
        entries: [...body(env).children].length,
        title: (env.document.getElementById('jsonl-viewer-title') as HTMLElement).textContent,
        id: (env.document.getElementById('jsonl-viewer-session-id') as HTMLElement).textContent,
      });
    },
  }),

  'transcript-no-marked': () => ({
    results: { readSessionJsonl: { entries: [entry('assistant', [{ type: 'text', text: 'Some **bold** and `code` and <tags> here\n```js\nlet a = 1;\n```\nend' }])] } },
    async run(h) {
      inPage(h.env, 'delete window.marked');
      await h.call('showJsonlViewer', SESSION2);
      h.snap('shown');
      h.record('text', {
        fallback: h.env.window.renderJsonlText ? (h.env.window.renderJsonlText as (t: string) => string)('a **b** `c` <d>') : null,
      });
    },
  }),

  'transcript-empty-and-errors': () => ({
    results: {},
    async run(h) {
      const { env } = h;
      h.answer('readSessionJsonl', { entries: [] });
      await h.call('showJsonlViewer', SESSION);
      h.snap('no entries');
      h.answer('readSessionJsonl', { entries: [{ type: 'summary' }, { type: 'progress', data: { type: 'hook_progress' } }] });
      await h.call('showJsonlViewer', SESSION);
      h.snap('nothing to show');
      h.answer('readSessionJsonl', {});
      await h.call('showJsonlViewer', SESSION);
      h.snap('no entries key');
      h.answer('readSessionJsonl', { error: 'Cannot read <this>' });
      await h.call('showJsonlViewer', SESSION);
      h.snap('error');
      h.answer('readSessionJsonl', () => Promise.reject(new Error('IPC failed')));
      await h.call('showJsonlViewer', SESSION2);
      h.snap('thrown');
      await env.settle();
    },
  }),

  'transcript-requests': () => ({
    async run(h) {
      const { env } = h;
      const first = deferred();
      const second = deferred();
      const replies = [first, second];
      h.answer('readSessionJsonl', () => replies.shift()!.promise);
      const a = h.start('showJsonlViewer', SESSION);
      h.snap('first loading');
      const b = h.start('showJsonlViewer', SESSION2);
      h.snap('second loading');
      first.resolve({ error: 'stale reply' });
      await a;
      h.snap('stale ignored');
      inPage(env, "document.getElementById('jsonl-viewer').style.display = 'none'; activeSessionId = 'terminal'");
      second.resolve({ error: 'reply after leaving' });
      await b;
      h.snap('left before the reply');
      const third = h.call('openJsonlViewer', SESSION);
      await third;
      h.record('current', [
        h.env.window.isJsonlViewCurrent ? (h.env.window.isJsonlViewCurrent as (r: number, s: object) => boolean)(99, SESSION) : null,
      ]);
      h.snap('opened by itself');
    },
  }),

  'transcript-search': () => ({
    results: { readSessionJsonl: { entries: SEARCH_ENTRIES } },
    async run(h) {
      const { env } = h;
      await h.call('showJsonlViewer', SESSION);
      h.snap('shown');
      // Other keys and a hidden viewer do nothing.
      await env.keydown('#jsonl-viewer-body', 'f');
      await env.keydown('#jsonl-viewer-body', 'f', { ctrlKey: true, shiftKey: true });
      await env.keydown('#jsonl-viewer-body', 'f', { ctrlKey: true, altKey: true });
      await env.keydown('#jsonl-viewer-body', 'g', { ctrlKey: true });
      h.snap('ignored keys', { bar: !!env.document.querySelector('.message-search-bar') });
      await find(h);
      h.snap('bar open');
      await typeInSearch(h, 'retry');
      h.snap('retry searched');
      await press(h, 'Enter');
      h.snap('next');
      await press(h, 'Enter');
      await press(h, 'Enter');
      h.snap('third');
      await press(h, 'Enter', { shiftKey: true });
      h.snap('previous');
      await env.click('.terminal-search-next');
      await env.click('.terminal-search-next');
      await env.click('.terminal-search-next');
      await env.click('.terminal-search-next');
      h.snap('wrapped forward');
      await env.click('.terminal-search-prev');
      h.snap('wrapped back');
      await typeInSearch(h, 'zzz');
      h.snap('no result');
      await typeInSearch(h, 'THE');
      h.snap('case insensitive');
      await env.input('.message-search-bar input', 'r');
      await press(h, 'Enter');
      h.snap('enter before the timer');
      await env.tick(100);
      await typeInSearch(h, 'a.b(c');
      h.snap('regex characters');
      await press(h, 'Escape');
      h.snap('closed by escape');
      await find(h);
      h.snap('reopened');
      await env.click('.terminal-search-close');
      h.snap('closed by the button');
      await find(h);
      await typeInSearch(h, 'retry');
      // The viewer shows another one: the search closes, without taking focus.
      await h.call('showJsonlViewer', SESSION2);
      h.snap('another session');
      await find(h);
      await typeInSearch(h, 'retry');
      h.snap('search again');
      inPage(env, "document.getElementById('jsonl-viewer').style.display = 'none'");
      await find(h);
      h.snap('hidden viewer');
    },
  }),

  'transcript-search-selection': () => ({
    results: { readSessionJsonl: { entries: SEARCH_ENTRIES } },
    async run(h) {
      const { env } = h;
      await h.call('showJsonlViewer', SESSION);
      const text = env.document.querySelector('.jsonl-text strong') as HTMLElement;
      const range = env.document.createRange();
      range.selectNodeContents(text);
      const selection = env.window.getSelection() as Selection;
      selection.removeAllRanges();
      selection.addRange(range);
      await find(h);
      h.snap('selection searched');
      await press(h, 'Escape');
      selection.removeAllRanges();
      await find(h);
      h.snap('no selection');
      // The same keys inside a viewer panel beside the messages keep their own find.
      const panel = env.document.createElement('div');
      panel.className = 'viewer-panel-editor';
      const input = env.document.createElement('input');
      panel.appendChild(input);
      env.document.body.appendChild(panel);
      await press(h, 'Escape');
      await env.keydown(input as unknown as string, 'f', { ctrlKey: true });
      h.snap('editor keeps its find', { bar: (env.document.querySelector('.message-search-bar') as HTMLElement).style.display });
    },
  }),

  // --- A session that is not running ---

  'stopped-select-stopped': () => ({
    results: { getActiveSessions: [], readSessionTail: tail(3, 0, 0) },
    async run(h) {
      await h.call('selectSession', stopped());
      h.snap('shown');
      h.record('shown', { shown: h.env.window.stoppedSessionShown ? (h.env.window.stoppedSessionShown as (id: string) => boolean)('s1') : null });
    },
  }),

  'stopped-select-running': () => ({
    results: { getActiveSessions: ['s1'], readSessionTail: tail(2, 0, 0) },
    async run(h) {
      await h.call('selectSession', stopped());
      h.snap('asked main, running');
      inPage(h.env, "openSessions.set('s2', { closed: false })");
      await h.call('selectSession', stopped({ sessionId: 's2' }));
      h.snap('terminal here');
      inPage(h.env, "openSessions.set('s3', { closed: true })");
      await h.call('selectSession', stopped({ sessionId: 's3' }));
      h.snap('closed terminal, main says no');
      await h.call('selectSession', stopped({ type: 'terminal', sessionId: 't1' }));
      h.snap('terminal session');
      await h.call('selectSession', stopped({ archived: 1, sessionId: 's4' }));
      h.snap('archived');
    },
  }),

  'stopped-select-api-fails': () => ({
    results: { getActiveSessions: () => Promise.reject(new Error('no main')), readSessionTail: tail(2, 0, 0) },
    async run(h) {
      inPage(h.env, "activePtyIds.add('s1')");
      await h.call('selectSession', stopped());
      h.snap('live by the ids');
      await h.call('selectSession', stopped({ sessionId: 's2' }));
      h.snap('not live');
    },
  }),

  'stopped-select-race': () => ({
    async run(h) {
      const answer = deferred();
      h.answer('getActiveSessions', () => answer.promise);
      h.answer('readSessionTail', tail(2, 0, 0));
      const first = h.start('selectSession', stopped());
      const second = h.start('selectSession', stopped({ sessionId: 's2' }));
      answer.resolve([]);
      await first;
      await second;
      h.snap('last one wins');
    },
  }),

  'stopped-tail': () => ({
    async run(h) {
      const { env } = h;
      h.answer('getActiveSessions', []);
      h.answer('readSessionJsonl', { entries: [entry('user', 'whole')] });
      h.answer('readSessionTail', { error: 'Session not found in cache' });
      await h.call('selectSession', stopped());
      h.snap('never wrote its transcript');
      h.answer('readSessionTail', { error: 'Disk <full>' });
      await h.call('selectSession', stopped());
      h.snap('error');
      h.answer('readSessionTail', () => Promise.reject(new Error('thrown')));
      await h.call('selectSession', stopped());
      h.snap('thrown');
      h.answer('readSessionTail', { entries: [] });
      await h.call('selectSession', stopped());
      h.snap('empty');
      const slow = deferred();
      h.answer('readSessionTail', () => slow.promise);
      const first = h.start('selectSession', stopped());
      await env.settle();
      h.snap('loading');
      await h.call('showJsonlViewer', stopped({ sessionId: 's2' }));
      slow.resolve(tail(2, 0, 0));
      await first;
      h.snap('dropped');
    },
  }),

  'stopped-resume': () => ({
    results: { getActiveSessions: [], readSessionTail: tail(2, 0, 0) },
    async run(h) {
      const { env } = h;
      await h.call('selectSession', stopped());
      await env.click('#stopped-resume');
      h.snap('resumed');
      inPage(env, '__openResult = { error: "Could not start <it>" }');
      await h.call('selectSession', stopped());
      await env.click('#stopped-resume');
      h.snap('main said no');
      inPage(env, '__openResult = undefined; __openThrows = true');
      await h.call('selectSession', stopped());
      await env.click('#stopped-resume');
      h.snap('threw');
      inPage(env, '__openThrows = false');
      await h.call('selectSession', stopped({ archived: 1 }));
      h.snap('archived');
      await env.click('#stopped-resume');
      h.snap('unarchived and resumed');
      inPage(env, '__unarchiveOk = false');
      await h.call('selectSession', stopped({ archived: 1 }));
      await env.click('#stopped-resume');
      h.snap('unarchive failed');
      inPage(env, '__unarchiveOk = true');
      await h.call('selectSession', stopped());
      await env.click('#stopped-options');
      h.snap('with options');
      await env.click('#stopped-fork');
      h.snap('fork');
      await h.call('selectSession', stopped({ runtime: 'opencode' }));
      h.snap('no fork for it');
      h.record('shown', { s1: h.env.window.stoppedSessionShown ? (h.env.window.stoppedSessionShown as (id: string) => boolean)('s1') : null });
    },
  }),

  'stopped-running-sync': () => ({
    results: { getActiveSessions: [], readSessionTail: tail(2, 0, 0) },
    async run(h) {
      const { env } = h;
      await h.call('selectSession', stopped());
      inPage(env, "activePtyIds.add('s1')");
      await h.call('syncStoppedSession');
      h.snap('running elsewhere');
      await env.click('#stopped-resume');
      h.snap('open');
      inPage(env, "activePtyIds.delete('s1'); sessionMap.set('s1', { sessionId: 's1', archived: 1, runtime: 'claude' })");
      await h.call('syncStoppedSession');
      h.snap('renamed and archived in the lists');
      await h.call('hideStoppedSession');
      h.snap('hidden');
      await h.call('syncStoppedSession');
      h.snap('sync with none');
      inPage(env, "openSessions.set('s1', { closed: false })");
      h.record('shown while it runs', { s1: (h.env.window.stoppedSessionShown as (id: string) => boolean)('s1') });
      inPage(env, "openSessions.set('s1', { closed: true })");
      h.record('shown when it ended', { s1: (h.env.window.stoppedSessionShown as (id: string) => boolean)('s1') });
    },
  }),

  'stopped-earlier': () => ({
    async run(h) {
      const { env } = h;
      h.answer('getActiveSessions', []);
      h.answer('readSessionTail', tail(3, 25, 12));
      h.answer('readSessionBefore', (_id: string, before: number, count: number) => Promise.resolve({
        entries: Array.from({ length: Math.min(count, before) }, (_, i) => entry('user', `Earlier ${before - i}`)).reverse(),
        before: Math.max(0, before - count),
        earlier: Math.max(0, before - count),
      }));
      await h.call('selectSession', stopped());
      h.snap('first look');
      // A keyboard click, and one a pointer made (it loads on release).
      await env.dispatch('#load-earlier-btn', 'click', { detail: 1 }, 'MouseEvent');
      h.snap('pointer click does nothing');
      await env.click('#load-earlier-btn');
      h.snap('keyboard click loads 10');
      await env.keydown('#load-earlier-btn', 'ArrowUp');
      h.snap('arrow up');
      await env.keydown('#load-earlier-btn', 'ArrowUp');
      await env.keydown('#load-earlier-btn', 'ArrowDown');
      await env.keydown('#load-earlier-btn', 'ArrowDown');
      await env.keydown('#load-earlier-btn', 'ArrowDown');
      h.snap('arrows within the choices');
      await env.keydown('#load-earlier-btn', 'Escape');
      await env.keydown('#load-earlier-btn', 'a');
      h.snap('other keys');
      // A press, slid up.
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      h.snap('pressed');
      await env.dispatch('#load-earlier-btn', 'pointermove', { clientY: 240 }, 'MouseEvent');
      h.snap('slid up');
      await env.dispatch('#load-earlier-btn', 'pointermove', { clientY: 20 }, 'MouseEvent');
      h.snap('slid far up');
      await env.dispatch('#load-earlier-btn', 'pointerup', { clientY: 20 }, 'MouseEvent');
      h.snap('released');
      // A press cancelled.
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      await env.dispatch('#load-earlier-btn', 'pointercancel', {}, 'Event');
      h.snap('cancelled');
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      await env.keydown('#load-earlier-btn', 'Escape');
      h.snap('escaped');
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 2, clientY: 300 }, 'MouseEvent');
      h.snap('right button');
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      await env.dispatch('#load-earlier-btn', 'lostpointercapture', {}, 'Event');
      h.snap('lost the capture');
      // Scrolling away hides the button.
      inPage(env, "jsonlViewerBody.scrollTop = 500");
      await env.dispatch('#jsonl-viewer-body', 'scroll', {}, 'Event');
      h.snap('scrolled down');
      inPage(env, "jsonlViewerBody.scrollTop = 20");
      await env.dispatch('#jsonl-viewer-body', 'scroll', {}, 'Event');
      h.snap('scrolled up');
      await h.call('loadEarlierMessages', 100);
      h.snap('all of it');
      await h.call('loadEarlierMessages', 10);
      h.snap('nothing earlier');
    },
  }),

  'stopped-earlier-errors': () => ({
    async run(h) {
      const { env } = h;
      h.answer('getActiveSessions', []);
      h.answer('readSessionTail', tail(2, 5, 5));
      await h.call('selectSession', stopped());
      h.answer('readSessionBefore', { error: 'Cannot <read>' });
      await env.click('#load-earlier-btn');
      h.snap('error');
      h.answer('readSessionBefore', () => Promise.reject(new Error('IPC gone')));
      await env.click('#load-earlier-btn');
      h.snap('thrown');
      const slow = deferred();
      h.answer('readSessionBefore', () => slow.promise);
      const loading = h.start('loadEarlierMessages', 10);
      await env.settle();
      h.snap('loading');
      const again = h.start('loadEarlierMessages', 10);
      await again;
      await env.dispatch('#load-earlier-btn', 'pointerdown', { button: 0, clientY: 300 }, 'MouseEvent');
      h.snap('press ignored while loading');
      await h.call('selectSession', stopped({ sessionId: 's2' }));
      slow.resolve({ entries: [entry('user', 'late')], before: 0, earlier: 0 });
      await loading;
      h.snap('dropped');
    },
  }),

  'stopped-view-messages': () => ({
    async run(h) {
      const { env } = h;
      h.answer('getActiveSessions', []);
      h.answer('readSessionTail', tail(2, 4, 4));
      h.answer('readSessionJsonl', { entries: [entry('user', 'the whole thing')] });
      await h.call('selectSession', stopped());
      await h.call('showJsonlViewer', stopped({ sessionId: 's2' }));
      h.snap('whole conversation, no bar');
      inPage(env, 'jsonlViewerBody.scrollTop = 0');
      await env.dispatch('#jsonl-viewer-body', 'scroll', {}, 'Event');
      h.snap('its scrolling does not bring the button back');
    },
  }),
};

function body(env: Env): HTMLElement {
  return env.document.getElementById('jsonl-viewer-body') as HTMLElement;
}
