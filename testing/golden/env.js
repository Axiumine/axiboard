// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// env.js — a deterministic jsdom window: a fake clock for Date and the timers,
// a seeded Math.random, in-memory storage, recorded dialogs and clipboard, the
// browser APIs jsdom lacks, a fake window.api, and helpers to interact with it.
'use strict';

const { createFakeApi } = require('./fake-api');
const { normalizeHtml } = require('./normalize');

/** 2026-01-01T00:00:00Z: the clock's default start. */
const DEFAULT_NOW = Date.UTC(2026, 0, 1);

/**
 * A fake clock: setTimeout/setInterval/requestAnimationFrame only run when
 * the test moves time with tick() or runAll().
 */
class FakeClock {
  constructor(now = DEFAULT_NOW) {
    this.now = now;
    this.start = now;
    this.nextId = 1;
    /** @type {Map<number, {id:number, at:number, fn:Function, args:unknown[], every:number|null}>} */
    this.timers = new Map();
  }
  add(fn, ms, args, every) {
    const id = this.nextId++;
    const delay = Math.max(0, Number(ms) || 0);
    this.timers.set(id, { id, at: this.now + (every == null ? delay : Math.max(1, delay)), fn, args, every: every == null ? null : Math.max(1, delay) });
    return id;
  }
  clear(id) { this.timers.delete(id); }
  /** The earliest timer due at or before `limit`. */
  due(limit) {
    let best = null;
    for (const t of this.timers.values()) {
      if (t.at <= limit && (!best || t.at < best.at || (t.at === best.at && t.id < best.id))) best = t;
    }
    return best;
  }
  run(t) {
    this.now = t.at;
    if (t.every == null) this.timers.delete(t.id);
    else t.at += t.every;
    t.fn(...t.args);
  }
  /** Moves time by `ms`, running every timer due on the way, in order. */
  tick(ms) {
    const target = this.now + ms;
    let guard = 0;
    for (let t = this.due(target); t; t = this.due(target)) {
      if (++guard > 100000) throw new Error('FakeClock.tick: more than 100000 timers ran');
      this.run(t);
    }
    this.now = target;
  }
  /** Runs one-shot timers (not intervals) until none is left; returns how many ran. */
  runAll(limit = 1000) {
    let ran = 0;
    for (;;) {
      let next = null;
      for (const t of this.timers.values()) {
        if (t.every == null && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) next = t;
      }
      if (!next) return ran;
      if (++ran > limit) throw new Error(`FakeClock.runAll: more than ${limit} timers`);
      this.run(next);
    }
  }
  pending() { return this.timers.size; }
}

/** mulberry32: a small seeded generator. */
function seededRandom(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An in-memory Storage. */
function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, String(v)]));
  return {
    get length() { return data.size; },
    key: i => [...data.keys()][i] ?? null,
    getItem: k => (data.has(String(k)) ? data.get(String(k)) : null),
    setItem: (k, v) => { data.set(String(k), String(v)); },
    removeItem: k => { data.delete(String(k)); },
    clear: () => data.clear(),
    /** Everything stored, as a plain object (for goldens). */
    dump: () => Object.fromEntries([...data].sort((a, b) => (a[0] < b[0] ? -1 : 1))),
  };
}

function define(target, name, value) {
  Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });
}

/** Installs the stubs and the fakes on a jsdom window. */
function prepareWindow(window, env, opts) {
  const clock = env.clock;
  if (clock) {
    const RealDate = window.Date;
    class FakeDate extends RealDate {
      constructor(...args) { if (args.length) super(...args); else super(clock.now); }
      static now() { return clock.now; }
    }
    define(window, 'Date', FakeDate);
    define(window, 'setTimeout', (fn, ms, ...args) => clock.add(typeof fn === 'string' ? () => window.eval(fn) : fn, ms, args, null));
    define(window, 'setInterval', (fn, ms, ...args) => clock.add(typeof fn === 'string' ? () => window.eval(fn) : fn, ms, args, ms));
    define(window, 'clearTimeout', id => clock.clear(id));
    define(window, 'clearInterval', id => clock.clear(id));
    define(window, 'requestAnimationFrame', cb => clock.add(() => cb(clock.now - clock.start), 16, [], null));
    define(window, 'cancelAnimationFrame', id => clock.clear(id));
    define(window, 'requestIdleCallback', cb => clock.add(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 1, [], null));
    define(window, 'cancelIdleCallback', id => clock.clear(id));
    if (window.performance) define(window.performance, 'now', () => clock.now - clock.start);
  } else {
    if (!window.requestAnimationFrame) define(window, 'requestAnimationFrame', cb => window.setTimeout(() => cb(Date.now()), 16));
    if (!window.cancelAnimationFrame) define(window, 'cancelAnimationFrame', id => window.clearTimeout(id));
  }
  if (opts.seed !== false) define(window.Math, 'random', seededRandom(opts.seed ?? 1));

  define(window, 'localStorage', env.localStorage);
  define(window, 'sessionStorage', env.sessionStorage);

  define(window, 'matchMedia', query => {
    const matches = typeof opts.matchMedia === 'function' ? !!opts.matchMedia(query) : false;
    return {
      matches, media: query, onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
    };
  });
  const observer = name => class {
    constructor(callback) { this.callback = callback; env.observers.push({ type: name, observer: this }); }
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  };
  define(window, 'ResizeObserver', observer('ResizeObserver'));
  define(window, 'IntersectionObserver', observer('IntersectionObserver'));
  // Electron's pages have a MessageChannel, jsdom's do not: react-dom/server (in the islands bundles) makes one
  // when it loads. One without OS ports, so it never keeps the test process alive.
  if (typeof window.MessageChannel !== 'function') {
    define(window, 'MessageChannel', class {
      constructor() {
        const port1 = { onmessage: null, close() {} };
        this.port1 = port1;
        this.port2 = { postMessage: data => { window.setTimeout(() => { if (port1.onmessage) port1.onmessage({ data }); }, 0); }, close() {} };
      }
    });
  }

  const clipboard = {
    writeText: async text => { env.clipboard.push(String(text)); },
    readText: async () => env.clipboard[env.clipboard.length - 1] ?? '',
    write: async items => { env.clipboard.push(items); },
  };
  try { Object.defineProperty(window.navigator, 'clipboard', { value: clipboard, configurable: true }); } catch {}

  const dialogs = opts.dialogs || {};
  define(window, 'alert', message => { env.dialogs.push({ type: 'alert', message: String(message ?? '') }); });
  define(window, 'confirm', message => {
    env.dialogs.push({ type: 'confirm', message: String(message ?? '') });
    return dialogs.confirm ?? true;
  });
  define(window, 'prompt', (message, value) => {
    env.dialogs.push({ type: 'prompt', message: String(message ?? ''), value: value ?? null });
    return dialogs.prompt ?? null;
  });
  define(window, 'open', (url, target) => { env.opened.push({ url: String(url), target: target ?? null }); return null; });
  define(window, 'scrollTo', () => {});
  define(window, 'scrollBy', () => {});
  const proto = window.Element.prototype;
  if (!proto.scrollIntoView) define(proto, 'scrollIntoView', function () {});
  if (!proto.scrollTo) define(proto, 'scrollTo', function () {});

  define(window, 'api', env.fake.api);
  for (const [name, value] of Object.entries(opts.globals || {})) define(window, name, value);
}

/** Lets pending Promise callbacks (and the api's canned Promises) run. */
async function settle(rounds = 5) {
  for (let i = 0; i < rounds; i++) await new Promise(resolve => setImmediate(resolve));
}

/**
 * The interactions, the same for the legacy page and the React component.
 * `wrap` runs each dispatch (React passes act).
 */
/** The root itself when it matches, else the first match under it, else in the whole document. */
function query(env, root, selector) {
  if (root.matches && root.matches(selector)) return root;
  return root.querySelector(selector) || env.document.querySelector(selector);
}

function interactions(env, rootOf, wrap) {
  const find = selector => {
    const el = typeof selector === 'string' ? query(env, rootOf(), selector) : selector;
    if (!el) throw new Error(`golden: nothing matches ${selector}`);
    return el;
  };
  const win = () => env.window;
  const fire = async (selector, make) => {
    const el = find(selector);
    await wrap(() => { make(el); });
    await settle();
    return el;
  };
  /** Sets a control's value the way typing does, through the prototype setter React watches. */
  const setValue = (el, value) => {
    const proto = el.localName === 'select' ? win().HTMLSelectElement.prototype
      : el.localName === 'textarea' ? win().HTMLTextAreaElement.prototype : win().HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  };
  return {
    /** @param {string|Element} selector */
    click: selector => fire(selector, el => el.dispatchEvent(new (win().MouseEvent)('click', { bubbles: true, cancelable: true, button: 0 }))),
    /** Types `value` into an input or textarea: sets it, then fires input. */
    input: (selector, value) => fire(selector, el => {
      setValue(el, value);
      el.dispatchEvent(new (win().Event)('input', { bubbles: true }));
    }),
    /** Picks `value` in a select (or sets a control): sets it, then fires input and change. */
    change: (selector, value) => fire(selector, el => {
      if (value !== undefined) setValue(el, value);
      el.dispatchEvent(new (win().Event)('input', { bubbles: true }));
      el.dispatchEvent(new (win().Event)('change', { bubbles: true }));
    }),
    /** Fires keydown (and keyup) with `key` and modifiers ({ctrlKey, metaKey, shiftKey, altKey, code}). */
    keydown: (selector, key, init = {}) => fire(selector, el => {
      const KeyboardEvent = win().KeyboardEvent;
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
      el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true, ...init }));
    }),
    /** Any event: `dispatch(sel, 'contextmenu', {clientX: 3}, 'MouseEvent')`. */
    dispatch: (selector, type, init = {}, ctor = 'Event') => fire(selector, el => {
      el.dispatchEvent(new (win()[ctor])(type, { bubbles: true, cancelable: true, ...init }));
    }),
    /** Runs `fn(window)` as an interaction (inside act for React): calls a page function such as window.openProcessViewer. */
    run: async fn => {
      let out;
      await wrap(() => { out = fn(env.window); });
      await settle();
      return out;
    },
    /** Moves the fake clock (runs the timers due), then lets Promises settle. */
    tick: async ms => {
      if (!env.clock) throw new Error('golden: tick needs the fake clock (time: false was given)');
      await wrap(() => { env.clock.tick(ms); });
      await settle();
    },
    /** Calls the listeners of an on* subscription of window.api. */
    emit: async (method, ...args) => {
      let n = 0;
      await wrap(() => { n = env.fake.emit(method, ...args); });
      await settle();
      return n;
    },
  };
}

/**
 * @typedef {object} EnvOptions
 * @property {string} [html]  the page's HTML (default: an empty page)
 * @property {string} [url='http://localhost/index.html']  sets location (and its query, for the page modes)
 * @property {number|false} [time]  the fake clock's start (ms); false keeps real time and timers
 * @property {number|false} [seed=1]  Math.random's seed; false keeps the real one
 * @property {Record<string,string>} [localStorage]  initial contents
 * @property {Record<string,string>} [sessionStorage]  initial contents
 * @property {Record<string, unknown>} [results]  canned window.api results (see createFakeApi)
 * @property {import('./fake-api').FakeApi} [api]  a fake api of one's own instead
 * @property {Record<string, unknown>} [globals]  set on window before any script (e.g. PROJECT_WINDOW: true)
 * @property {{confirm?: boolean, prompt?: string|null}} [dialogs]  answers of confirm()/prompt()
 * @property {(query: string) => boolean} [matchMedia]  which media queries match (default none)
 * @property {'collect'|'print'} [console='collect']  the page's console output
 */

/**
 * A jsdom window made deterministic. Returns the env every other helper builds on.
 * @param {EnvOptions} [opts]
 */
function createEnv(opts = {}) {
  const { JSDOM, VirtualConsole } = require('jsdom');
  const virtualConsole = new VirtualConsole();
  const env = {
    /** @type {any} */ window: null,
    /** @type {any} */ document: null,
    dom: null,
    clock: opts.time === false ? null : new FakeClock(opts.time ?? DEFAULT_NOW),
    fake: opts.api || createFakeApi({ results: opts.results }),
    localStorage: memoryStorage(opts.localStorage),
    sessionStorage: memoryStorage(opts.sessionStorage),
    /** console calls of the page: {level, args} */ console: [],
    /** jsdom errors (uncaught errors in handlers, "not implemented") */ errors: [],
    /** alert/confirm/prompt calls */ dialogs: [],
    /** navigator.clipboard writes */ clipboard: [],
    /** window.open calls */ opened: [],
    observers: [],
    settle,
  };
  if (opts.console === 'print') virtualConsole.forwardTo(console);
  else {
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
      virtualConsole.on(level, (...args) => env.console.push({ level, args: args.map(String) }));
    }
  }
  virtualConsole.on('jsdomError', error => env.errors.push(error));
  const dom = new JSDOM(opts.html ?? '<!doctype html><html><head></head><body></body></html>', {
    url: opts.url || 'http://localhost/index.html',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  env.dom = dom;
  env.window = dom.window;
  env.document = dom.window.document;
  prepareWindow(dom.window, env, opts);
  env.api = env.fake.api;
  env.calls = env.fake.calls;
  /** Runs code in the window (reads lexical globals of classic scripts, e.g. `env.eval('repoWebLinks')`). */
  env.eval = code => dom.window.eval(code);
  // A Promise of the page that rejects with nobody listening is logged by a
  // browser, not fatal: collect it in env.errors instead of letting it end
  // the test process. Rejections from the test's own realm stay fatal.
  const onRejection = reason => {
    if (reason instanceof dom.window.Error || (reason && reason.constructor && reason.constructor.name in dom.window && reason instanceof dom.window[reason.constructor.name])) {
      env.errors.push(reason);
      return;
    }
    process.removeListener('unhandledRejection', onRejection);
    throw reason;
  };
  process.on('unhandledRejection', onRejection);
  env.close = () => {
    process.removeListener('unhandledRejection', onRejection);
    try { dom.window.close(); } catch {}
  };
  return env;
}

/** Adds html(), snapshot() and the interactions to an env, rooted at `rootOf()`. */
function withView(env, rootOf, wrap) {
  Object.assign(env, interactions(env, rootOf, wrap));
  /** The normalized HTML of `selector` under the root (the root's children when omitted). */
  env.html = (selector, opts = {}) => {
    if (!selector) return normalizeHtml(rootOf(), { ...opts, inner: true });
    const el = query(env, rootOf(), selector);
    if (!el) throw new Error(`golden: nothing matches ${selector}`);
    return normalizeHtml(el, opts);
  };
  /**
   * {html, calls} of the view: the HTML of `selector` and the api calls since
   * the last snapshot (or the start); `extra` is merged in (e.g. storage).
   */
  env.snapshot = (selector, { normalize, extra } = {}) => ({
    html: env.html(selector, normalize),
    calls: env.fake.take(),
    ...(extra || {}),
  });
  return env;
}

module.exports = { createEnv, withView, settle, FakeClock, memoryStorage, seededRandom, DEFAULT_NOW };
