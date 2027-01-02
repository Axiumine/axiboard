// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The transcript viewer's page (transcript.fixtures.ts): the stubs it loads with, and how a scenario drives it.
/// <reference lib="dom" />

import { list, element, pageFunction, callPage, copyOf, evaluate } from '../read';

type Win = Window & typeof globalThis & Record<string, unknown>;

/** What the harness env gives (testing/golden/env.js, with the interactions). */
export interface Env {
  window: Win;
  document: Document;
  fake: { take(): unknown[]; setResult(method: string, result: unknown): void };
  console: unknown[];
  click(selector: string | Element): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  keydown(selector: string | Element, key: string, init?: object): Promise<unknown>;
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
const entryRect = Element.prototype.getBoundingClientRect;
Element.prototype.getBoundingClientRect = function () {
  if (this.parentElement !== jsonlViewerBody) return entryRect.call(this);
  const top = [...jsonlViewerBody.children].indexOf(this) * 100 - jsonlViewerBody.scrollTop;
  return { top, left: 0, width: 100, height: 100 };
};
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
export const PAGE_LEXICAL = ['sessionMap', 'openSessions', 'activeSessionId', 'activePtyIds', 'jsonlViewer', 'jsonlViewerTitle', 'jsonlViewerSessionId', 'jsonlViewerBody', 'placeholder', 'terminalArea'];

/** The page's scripts the legacy side loads, in tag order. */
export const LEGACY_SCRIPTS = ['earlier-messages.js', 'message-search.js', 'jsonl-viewer.js', 'stopped-session.js'];

export const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);

// --- A helper ---

export const deferred = () => {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<unknown>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const MARKED = `window.marked = { parse: text => '<p>' + text.replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>') + '</p>' };`;

/** Plays a scenario on an env whose page has the stubs and the functions installed; returns what the goldens keep. */
export async function playScenario(env: Env, scenario: Scenario, normalize: (element: unknown) => string): Promise<unknown[]> {
  const steps: unknown[] = [];
  const win = env.window;
  const log = () => list(win.__log).splice(0);
  const body = () => element(env.document.getElementById('jsonl-viewer-body'));
  const h: Helpers = {
    env,
    async call(name, ...args) {
      return await pageFunction(win, name)(...args);
    },
    start(name, ...args) {
      return Promise.resolve(pageFunction(win, name)(...args));
    },
    snap(label, extra) {
      const active = env.document.activeElement;
      const overlay = env.document.body.querySelector(':scope > .jsonl-screenshot-fullscreen');
      steps.push({
        label,
        html: normalize(env.document.getElementById('jsonl-viewer')),
        overlays: overlay ? normalize(overlay) : null,
        calls: env.fake.take(),
        log: log(),
        highlights: callPage(win, '__highlights'),
        viewer: element(env.document.getElementById('jsonl-viewer')).style.display,
        scrollTop: body().scrollTop,
        focus: active && active !== env.document.body ? active.id || active.className : null,
        console: env.console.splice(0),
        extra: extra ?? null,
      });
    },
    record(label, value) {
      steps.push({ label, value: copyOf(value) });
    },
    global(name) {
      return inPage(env, `typeof ${name} === 'undefined' ? undefined : ${name}`);
    },
    answer(method, result) {
      env.fake.setResult(method, result);
    },
  };
  inPage(env, MARKED);
  await scenario.run(h);
  await env.settle();
  steps.push({ label: 'end', calls: env.fake.take(), log: log(), console: env.console.splice(0) });
  return steps;
}

/** Runs code in the page. */
export const inPage = (env: Env, code: string): unknown => evaluate(env.window, code);
