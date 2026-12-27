// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// render-react.js — a React element rendered in the same deterministic jsdom
// window as a legacy page, with the same fake window.api, so its HTML and its
// api calls can be compared with the legacy view's.
'use strict';

const { createEnv, withView } = require('./env');

// What a component reaches as a bare global: while an env is installed they
// are the env window's (its fake clock, storage, api through window.api).
const GLOBALS = [
  'window',
  'self',
  'document',
  'navigator',
  'location',
  'localStorage',
  'sessionStorage',
  'Node',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLSelectElement',
  'HTMLTextAreaElement',
  'SVGElement',
  'Text',
  'DocumentFragment',
  'Event',
  'CustomEvent',
  'MouseEvent',
  'KeyboardEvent',
  'InputEvent',
  'FocusEvent',
  'getComputedStyle',
  'matchMedia',
  'ResizeObserver',
  'IntersectionObserver',
  'MutationObserver',
  'DOMParser',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'alert',
  'confirm',
  'prompt',
];
const TIME_GLOBALS = ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'];

/**
 * The legacy pages' lexical globals (top-level const/let of their classic
 * scripts) that island code reads by bare name (src/renderer/app/legacy.ts).
 * With `lexical: true` they read, at call time, what the env's window has
 * under that name (a window property or a lexical global of its scripts).
 */
const LEXICAL = ['sessionMap', 'openSessions', 'pendingSessions', 'attentionSessions', 'activeSessionId', 'gridViewActive', 'activePtyIds', 'cachedProjects', 'LAUNCH_CLIS', 'PROJECT_WINDOW', 'SESSION_WINDOW', 'sessionBusyState', 'isMac'];

/** @type {{ env: import('./types').CoreEnv, restore: () => void } | null} */
let installed = null;

/** Puts the env's window members on globalThis; returns the function that puts the old ones back. */
function installGlobals(/** @type {import('./types').CoreEnv} */ env, /** @type {{ lexical?: string[] }} */ { lexical = [] } = {}) {
  if (installed) installed.restore();
  const names = [...GLOBALS, ...(env.clock ? TIME_GLOBALS : [])];
  const saved = [...names, ...lexical].map((name) => ({ name, desc: Object.getOwnPropertyDescriptor(globalThis, name) }));
  for (const name of names) {
    Object.defineProperty(globalThis, name, { value: env.window[name], configurable: true, writable: true, enumerable: true });
  }
  for (const name of lexical) {
    Object.defineProperty(globalThis, name, {
      get: () => env.window.eval(`typeof ${name} === 'undefined' ? undefined : ${name}`),
      configurable: true,
      enumerable: true,
    });
  }
  const random = Math.random;
  Math.random = env.window.Math.random;
  const restore = () => {
    for (const { name, desc } of saved) {
      if (desc) Object.defineProperty(globalThis, name, desc);
      else Reflect.deleteProperty(globalThis, name);
    }
    Math.random = random;
    if (installed && installed.env === env) installed = null;
  };
  installed = { env, restore };
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  return restore;
}

/**
 * Renders `element` with react-dom/client inside act, in a fresh env (or
 * `opts.env`). The env's window members become globals until `unmount()`
 * (or the next renderReact), so the component's `window.api`, `Date.now`,
 * `setInterval` and `localStorage` are the fakes.
 * - `html`: the page to mount into (default an empty body); `container`: a
 *   selector in it (default: a new <div> appended to body).
 * - `lexical`: true (or a list of names) makes the legacy lexical globals
 *   that src/renderer/app/legacy.ts reads by bare name resolve in the env.
 * Returns the env plus `container`, html(selector), snapshot(selector), the
 * interactions (each inside act), `rerender(element)` and `unmount()`.
 * @param {import('./types').ViewElement} element
 * @param {import('./types').RenderOptions} [opts]
 * @returns {Promise<import('./types').ReactEnv>}
 */
async function renderReact(element, opts = {}) {
  const env = opts.env || createEnv(opts);
  const restore = installGlobals(env, { lexical: opts.lexical === true ? LEXICAL : opts.lexical || [] });
  // Required after the globals are in place: react-dom checks for a DOM once.
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const act = React.act;
  const container = opts.container ? env.document.querySelector(opts.container) : env.document.body.appendChild(env.document.createElement('div'));
  if (!container) {
    restore();
    throw new Error(`renderReact: nothing matches ${opts.container}`);
  }
  const root = createRoot(container);
  // Each interaction, and the Promises it starts, settle inside act, so the
  // state updates they cause are flushed before the snapshot.
  const wrap = async (/** @type {() => void} */ fn) => {
    await act(async () => {
      fn();
      await env.settle();
    });
  };
  const view = withView(env, () => container, wrap);
  try {
    await act(async () => {
      root.render(element);
      await env.settle();
    });
  } catch (error) {
    restore();
    env.close();
    throw error;
  }
  return Object.assign(view, {
    container,
    rerender: async (/** @type {import('./types').ViewElement} */ next) => {
      await act(async () => {
        root.render(next);
        await env.settle();
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      restore();
      env.close();
    },
  });
}

module.exports = { renderReact, installGlobals, LEXICAL };
