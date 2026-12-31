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

/** @typedef {import('./types').Listener} Listener */

/**
 * A fake clock: setTimeout/setInterval/requestAnimationFrame only run when
 * the test moves time with tick() or runAll().
 */
class FakeClock {
  constructor(/** @type {number} */ now = DEFAULT_NOW) {
    /** @type {number} */ this.now = now;
    /** @type {number} */ this.start = now;
    /** @type {number} */ this.nextId = 1;
    /** @type {Map<number, import('./types').FakeTimer>} */
    this.timers = new Map();
  }
  add(/** @type {Listener} */ fn, /** @type {unknown} */ ms, /** @type {unknown[]} */ args, /** @type {unknown} */ every) {
    const id = this.nextId++;
    const delay = Math.max(0, Number(ms) || 0);
    this.timers.set(id, { id, at: this.now + (every == null ? delay : Math.max(1, delay)), fn, args, every: every == null ? null : Math.max(1, delay) });
    return id;
  }
  clear(/** @type {number} */ id) {
    this.timers.delete(id);
  }
  /** The earliest timer due at or before `limit`. */
  due(/** @type {number} */ limit) {
    /** @type {import('./types').FakeTimer | null} */
    let best = null;
    for (const t of this.timers.values()) {
      if (t.at <= limit && (!best || t.at < best.at || (t.at === best.at && t.id < best.id))) best = t;
    }
    return best;
  }
  run(/** @type {import('./types').FakeTimer} */ t) {
    this.now = t.at;
    if (t.every == null) this.timers.delete(t.id);
    else t.at += t.every;
    t.fn(...t.args);
  }
  /** Moves time by `ms`, running every timer due on the way, in order. */
  tick(/** @type {number} */ ms) {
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
      /** @type {import('./types').FakeTimer | null} */
      let next = null;
      for (const t of this.timers.values()) {
        if (t.every == null && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) next = t;
      }
      if (!next) return ran;
      if (++ran > limit) throw new Error(`FakeClock.runAll: more than ${limit} timers`);
      this.run(next);
    }
  }
  pending() {
    return this.timers.size;
  }
}

/** mulberry32: a small seeded generator. */
function seededRandom(/** @type {number} */ seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An in-memory Storage. @returns {import('./types').MemoryStorage} */
function memoryStorage(/** @type {Record<string, unknown>} */ seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, String(v)]));
  return {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(String(k)) ?? null,
    setItem: (k, v) => {
      data.set(String(k), String(v));
    },
    removeItem: (k) => {
      data.delete(String(k));
    },
    clear: () => data.clear(),
    /** Everything stored, as a plain object (for goldens). */
    dump: () => Object.fromEntries([...data].sort((a, b) => (a[0] < b[0] ? -1 : 1))),
  };
}

function define(/** @type {object} */ target, /** @type {string} */ name, /** @type {unknown} */ value) {
  Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: true });
}

/** Installs the stubs and the fakes on a jsdom window. */
function prepareWindow(/** @type {import('./types').PageWindow} */ window, /** @type {import('./types').CoreEnv} */ env, /** @type {import('./types').EnvOptions} */ opts) {
  const clock = env.clock;
  if (clock) {
    /** @type {{ new (...args: (number | string | Date)[]): Date, now(): number }} */
    const RealDate = window.Date;
    const now = () => clock.now;
    class FakeDate extends RealDate {
      constructor(/** @type {(number | string | Date)[]} */ ...args) {
        if (args.length) super(...args);
        else super(now());
      }
      /** @override */
      static now() {
        return now();
      }
    }
    define(window, 'Date', FakeDate);
    define(window, 'setTimeout', (/** @type {string | Listener} */ fn, /** @type {number} */ ms, /** @type {unknown[]} */ ...args) => clock.add(typeof fn === 'string' ? () => window.eval(fn) : fn, ms, args, null));
    define(window, 'setInterval', (/** @type {string | Listener} */ fn, /** @type {number} */ ms, /** @type {unknown[]} */ ...args) => clock.add(typeof fn === 'string' ? () => window.eval(fn) : fn, ms, args, ms));
    define(window, 'clearTimeout', (/** @type {number} */ id) => clock.clear(id));
    define(window, 'clearInterval', (/** @type {number} */ id) => clock.clear(id));
    define(window, 'requestAnimationFrame', (/** @type {FrameRequestCallback} */ cb) => clock.add(() => cb(clock.now - clock.start), 16, [], null));
    define(window, 'cancelAnimationFrame', (/** @type {number} */ id) => clock.clear(id));
    define(window, 'requestIdleCallback', (/** @type {IdleRequestCallback} */ cb) => clock.add(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 1, [], null));
    define(window, 'cancelIdleCallback', (/** @type {number} */ id) => clock.clear(id));
    if (window.performance) define(window.performance, 'now', () => clock.now - clock.start);
  } else {
    if (!window.requestAnimationFrame) define(window, 'requestAnimationFrame', (/** @type {FrameRequestCallback} */ cb) => window.setTimeout(() => cb(Date.now()), 16));
    if (!window.cancelAnimationFrame) define(window, 'cancelAnimationFrame', (/** @type {number} */ id) => window.clearTimeout(id));
  }
  if (opts.seed !== false) define(window.Math, 'random', seededRandom(opts.seed ?? 1));

  define(window, 'localStorage', env.localStorage);
  define(window, 'sessionStorage', env.sessionStorage);

  define(window, 'matchMedia', (/** @type {string} */ query) => {
    const matches = typeof opts.matchMedia === 'function' ? !!opts.matchMedia(query) : false;
    return {
      matches,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return true;
      },
    };
  });
  const observer = (/** @type {string} */ name) =>
    class {
      /** @param {Listener} callback */
      constructor(callback) {
        /** @type {Listener} */
        this.callback = callback;
        env.observers.push({ type: name, observer: this });
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  define(window, 'ResizeObserver', observer('ResizeObserver'));
  define(window, 'IntersectionObserver', observer('IntersectionObserver'));
  // Electron's pages have a MessageChannel, jsdom's do not: react-dom/server (in the islands bundles) makes one
  // when it loads. One without OS ports, so it never keeps the test process alive.
  if (typeof window.MessageChannel !== 'function') {
    define(
      window,
      'MessageChannel',
      class {
        constructor() {
          /** @type {{ onmessage: ((event: { data: unknown }) => void) | null, close(): void }} */
          const port1 = { onmessage: null, close() {} };
          /** @type {typeof port1} */ this.port1 = port1;
          /** @type {{ postMessage(data: unknown): void, close(): void }} */
          this.port2 = {
            postMessage: (/** @type {unknown} */ data) => {
              window.setTimeout(() => {
                if (port1.onmessage) port1.onmessage({ data });
              }, 0);
            },
            close() {},
          };
        }
      },
    );
  }

  const clipboard = {
    writeText: async (/** @type {unknown} */ text) => {
      env.clipboard.push(String(text));
    },
    readText: async () => env.clipboard[env.clipboard.length - 1] ?? '',
    write: async (/** @type {unknown} */ items) => {
      env.clipboard.push(items);
    },
  };
  try {
    Object.defineProperty(window.navigator, 'clipboard', { value: clipboard, configurable: true });
  } catch {
    // A navigator that does not let its clipboard be replaced keeps its own.
  }

  const dialogs = opts.dialogs || {};
  define(window, 'alert', (/** @type {unknown} */ message) => {
    env.dialogs.push({ type: 'alert', message: String(message ?? '') });
  });
  define(window, 'confirm', (/** @type {unknown} */ message) => {
    env.dialogs.push({ type: 'confirm', message: String(message ?? '') });
    return dialogs.confirm ?? true;
  });
  define(window, 'prompt', (/** @type {unknown} */ message, /** @type {unknown} */ value) => {
    env.dialogs.push({ type: 'prompt', message: String(message ?? ''), value: value ?? null });
    return dialogs.prompt ?? null;
  });
  define(window, 'open', (/** @type {unknown} */ url, /** @type {unknown} */ target) => {
    env.opened.push({ url: String(url), target: target ?? null });
    return null;
  });
  define(window, 'scrollTo', () => {});
  define(window, 'scrollBy', () => {});
  const proto = window.Element.prototype;
  if (!proto.scrollIntoView) define(proto, 'scrollIntoView', function () {});
  if (!proto.scrollTo) define(proto, 'scrollTo', function () {});

  define(window, 'api', env.fake.api);
  for (const [name, value] of Object.entries(opts.globals || {})) define(window, name, value);
}

/** Lets pending Promise callbacks (and the api's canned Promises) run. */
async function settle(/** @type {number} */ rounds = 5) {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve));
}

/**
 * The interactions, the same for the legacy page and the React component.
 * `wrap` runs each dispatch (React passes act).
 */
/** @typedef {import('./types').Target} Target */

/** Whether the node is an element that matches the selector. @param {Element | Document} node @param {string} selector @returns {node is Element} */
const matchesSelf = (node, selector) => 'matches' in node && node.matches(selector);

/** The root itself when it matches, else the first match under it, else in the whole document. */
function query(/** @type {import('./types').CoreEnv} */ env, /** @type {Element | Document} */ root, /** @type {string} */ selector) {
  if (matchesSelf(root, selector)) return root;
  return root.querySelector(selector) || env.document.querySelector(selector);
}

/**
 * Runs a dispatch: React's wraps it in act.
 * @typedef {(fn: () => void) => void | Promise<void>} Wrap
 */

/** @returns {import('./types').Interactions} */
function interactions(/** @type {import('./types').CoreEnv} */ env, /** @type {() => Element | Document} */ rootOf, /** @type {Wrap} */ wrap) {
  const find = (/** @type {Target} */ selector) => {
    const el = typeof selector === 'string' ? query(env, rootOf(), selector) : selector;
    if (!el) throw new Error(`golden: nothing matches ${selector}`);
    return el;
  };
  const win = () => env.window;
  const fire = async (/** @type {Target} */ selector, /** @type {(el: Element | Document) => void} */ make) => {
    const el = find(selector);
    await wrap(() => {
      make(el);
    });
    await settle();
    return el;
  };
  /** The prototype that holds the value of a control of that tag. */
  const controlProto = (/** @type {string | undefined} */ name) => {
    if (name === 'select') return win().HTMLSelectElement.prototype;
    return name === 'textarea' ? win().HTMLTextAreaElement.prototype : win().HTMLInputElement.prototype;
  };
  /** Sets a control's value the way typing does, through the prototype setter React watches. */
  const setValue = (/** @type {Element | Document} */ el, /** @type {string} */ value) => {
    const proto = controlProto('localName' in el ? el.localName : undefined);
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  };
  return {
    click: (selector) =>
      fire(selector, (el) => {
        el.dispatchEvent(new (win().MouseEvent)('click', { bubbles: true, cancelable: true, button: 0 }));
      }),
    /** Types `value` into an input or textarea: sets it, then fires input. */
    input: (selector, value) =>
      fire(selector, (el) => {
        setValue(el, value);
        el.dispatchEvent(new (win().Event)('input', { bubbles: true }));
      }),
    /** Picks `value` in a select (or sets a control): sets it, then fires input and change. */
    change: (selector, value) =>
      fire(selector, (el) => {
        if (value !== undefined) setValue(el, value);
        el.dispatchEvent(new (win().Event)('input', { bubbles: true }));
        el.dispatchEvent(new (win().Event)('change', { bubbles: true }));
      }),
    /** Fires keydown (and keyup) with `key` and modifiers ({ctrlKey, metaKey, shiftKey, altKey, code}). */
    keydown: (selector, key, init = {}) =>
      fire(selector, (el) => {
        const KeyboardEvent = win().KeyboardEvent;
        el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
        el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true, ...init }));
      }),
    /** Any event: `dispatch(sel, 'contextmenu', {clientX: 3}, 'MouseEvent')`. */
    dispatch: (selector, type, init = {}, ctor = 'Event') =>
      fire(selector, (el) => {
        /** @type {typeof Event} */
        const Ctor = Reflect.get(Object(win()), ctor);
        el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, ...init }));
      }),
    /** Runs `fn(window)` as an interaction (inside act for React): calls a page function such as window.openProcessViewer. */
    run: async (fn) => {
      /** @type {Array<ReturnType<typeof fn>>} */
      const results = [];
      await wrap(() => {
        results.push(fn(env.window));
      });
      await settle();
      return await results[0];
    },
    /** Moves the fake clock (runs the timers due), then lets Promises settle. */
    tick: async (ms) => {
      const { clock } = env;
      if (!clock) throw new Error('golden: tick needs the fake clock (time: false was given)');
      await wrap(() => {
        clock.tick(ms);
      });
      await settle();
    },
    /** Calls the listeners of an on* subscription of window.api. */
    emit: async (method, ...args) => {
      let n = 0;
      await wrap(() => {
        n = env.fake.emit(method, ...args);
      });
      await settle();
      return n;
    },
  };
}

/** @typedef {import('./types').EnvOptions} EnvOptions */

/** An error of the window's realm (its Error, or an instance of one of its classes).
 * @param {Window & typeof globalThis} window
 * @param {unknown} reason
 * @returns {reason is Error}
 */
function isWindowError(window, reason) {
  if (reason instanceof window.Error) return true;
  if (!reason) return false;
  /** @type {unknown} */
  const made = Reflect.get(Object(reason), 'constructor');
  if (!made) return false;
  const name = String(Reflect.get(Object(made), 'name'));
  if (!(name in window)) return false;
  return reason instanceof Reflect.get(window, name);
}

/**
 * A jsdom window made deterministic. Returns the env every other helper builds on.
 * @param {EnvOptions} [opts]
 * @returns {import('./types').CoreEnv}
 */
function createEnv(opts = {}) {
  const { JSDOM, VirtualConsole } = require('jsdom');
  const virtualConsole = new VirtualConsole();
  /** console calls of the page @type {import('./types').ConsoleCall[]} */
  const logged = [];
  /** jsdom errors (uncaught errors in handlers, "not implemented") @type {Error[]} */
  const errors = [];
  if (opts.console === 'print') virtualConsole.forwardTo(console);
  else {
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
      virtualConsole.on(level, (...args) => logged.push({ level, args: args.map(String) }));
    }
  }
  virtualConsole.on('jsdomError', (error) => errors.push(error));
  const dom = new JSDOM(opts.html ?? '<!doctype html><html><head></head><body></body></html>', {
    url: opts.url || 'http://localhost/index.html',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  const fake = opts.api || createFakeApi({ results: opts.results });
  // A Promise of the page that rejects with nobody listening is logged by a
  // browser, not fatal: collect it in env.errors instead of letting it end
  // the test process. Rejections from the test's own realm stay fatal.
  const onRejection = (/** @type {unknown} */ reason) => {
    if (isWindowError(dom.window, reason)) {
      errors.push(reason);
      return;
    }
    process.removeListener('unhandledRejection', onRejection);
    throw reason;
  };
  process.on('unhandledRejection', onRejection);
  /** @type {import('./types').CoreEnv['dialogs']} */
  const dialogs = [];
  /** @type {import('./types').CoreEnv['opened']} */
  const opened = [];
  /** @type {import('./types').CoreEnv['observers']} */
  const observers = [];
  /** @type {unknown[]} navigator.clipboard writes */
  const clipboard = [];
  /** @type {import('./types').CoreEnv} */
  const env = {
    window: dom.window,
    document: dom.window.document,
    dom,
    clock: opts.time === false ? null : new FakeClock(opts.time ?? DEFAULT_NOW),
    fake,
    api: fake.api,
    calls: fake.calls,
    localStorage: memoryStorage(opts.localStorage),
    sessionStorage: memoryStorage(opts.sessionStorage),
    console: logged,
    errors,
    dialogs,
    clipboard,
    opened,
    observers,
    settle,
    // Reads lexical globals of classic scripts, e.g. `env.eval('repoWebLinks')`.
    eval: (code) => dom.window.eval(code),
    close: () => {
      process.removeListener('unhandledRejection', onRejection);
      try {
        dom.window.close();
      } catch {
        // A window that cannot be closed any more is as good as closed.
      }
    },
  };
  prepareWindow(env.window, env, opts);
  return env;
}

/**
 * Adds html(), snapshot() and the interactions to an env, rooted at `rootOf()`; returns the same env.
 * @param {import('./types').CoreEnv} env
 * @param {() => Element | Document} rootOf
 * @param {Wrap} wrap
 * @returns {import('./types').Env}
 */
function withView(env, rootOf, wrap) {
  /** @type {import('./types').View['html']} */
  const html = (selector, opts = {}) => {
    if (!selector) return normalizeHtml(rootOf(), { ...opts, inner: true });
    const el = query(env, rootOf(), selector);
    if (!el) throw new Error(`golden: nothing matches ${selector}`);
    return normalizeHtml(el, opts);
  };
  /** @type {import('./types').View['snapshot']} */
  const snapshot = (selector, { normalize, extra } = {}) => ({
    html: view.html(selector, normalize),
    calls: env.fake.take(),
    ...(extra || {}),
  });
  const view = Object.assign(env, interactions(env, rootOf, wrap), { html, snapshot });
  return view;
}

module.exports = { createEnv, withView, settle, FakeClock, memoryStorage, seededRandom, DEFAULT_NOW };
