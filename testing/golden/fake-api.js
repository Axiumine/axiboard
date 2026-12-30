// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// fake-api.js — a stand-in for the preload's window.api that records every call.
'use strict';

const SUBSCRIPTION = /(^|\.)on[A-Z]\w*$/;
// What the page tells the log about its own errors (app/report-error.ts) is a diagnostic, not a call the goldens pin: a scenario
// that makes the page throw (a test that changes the DOM under React) would record it in every step.
// The Factory tab tells the project's tab bar how many jobs wait for the user (views/factory/FactoryTabLabel.tsx): its reads are not
// what a project page's goldens pin either. The Queue tab's label reads its queue the same way (views/merge-queue/QueueTabLabel.tsx).
const DIAGNOSTICS = new Set(['reportPageError', 'getFactoryState', 'onFactoryChanged', 'getMergeQueue', 'onMergeQueueChanged']);

/** @typedef {import('./types').Listener} Listener */

// Object.prototype.toString, reached without the `Object` type.
const { toString: tagOf } = {};
/** @returns {value is unknown[]} */
const isArray = (/** @type {unknown} */ value) => Array.isArray(value);
/** @returns {value is Listener} */
const isFn = (/** @type {unknown} */ value) => typeof value === 'function';
/** @returns {value is Date} */
const isDate = (/** @type {object} */ value, /** @type {string} */ tag) => tag === '[object Date]';
/** @returns {value is Map<unknown, unknown>} */
const isMap = (/** @type {object} */ value, /** @type {string} */ tag) => tag === '[object Map]';
/** @returns {value is Set<unknown>} */
const isSet = (/** @type {object} */ value, /** @type {string} */ tag) => tag === '[object Set]';
/** A DOM node of any realm. @returns {value is { nodeType: number, nodeName: string }} */
const isNodeLike = (/** @type {object} */ value) => typeof Reflect.get(value, 'nodeType') === 'number' && typeof Reflect.get(value, 'nodeName') === 'string';
/** A typed array (or a DataView, which Array.from copies as empty). @returns {value is ArrayBufferView & ArrayLike<unknown>} */
const isView = (/** @type {object} */ value) => ArrayBuffer.isView(value);

/** A value that is no object (and no function, and not undefined) as JSON can keep it. @returns {unknown} */
function clonePrimitive(/** @type {unknown} */ value) {
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'symbol') return String(value);
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
  return value;
}

/** The copy of a list or a record (no Date, no DOM node, not seen on the way to here). @returns {unknown} */
function cloneObject(/** @type {object} */ value, /** @type {string} */ tag, /** @type {WeakSet<object>} */ seen) {
  if (isArray(value)) return value.map((v) => cloneArg(v, seen));
  if (isMap(value, tag)) return [...value].map(([k, v]) => [cloneArg(k, seen), cloneArg(v, seen)]);
  if (isSet(value, tag)) return [...value].map((v) => cloneArg(v, seen));
  if (isView(value)) return Array.from(value);
  /** @type {Record<string, unknown>} */
  const copy = {};
  for (const key of Object.keys(value)) {
    /** @type {unknown} */
    const item = Reflect.get(value, key);
    if (item !== undefined) copy[key] = cloneArg(item, seen);
  }
  return copy;
}

/**
 * A JSON-safe deep copy of a call argument: functions become '[fn]', DOM nodes
 * '[node TAG]', Dates their ISO string, Maps and Sets arrays, cycles '[circular]',
 * undefined inside arrays '[undefined]' (dropped from objects, as JSON does).
 * Works across realms (values made inside a jsdom window).
 * @param {unknown} value
 * @param {WeakSet<object>} [seen] the objects already copied, to spot a cycle
 * @returns {unknown}
 */
function cloneArg(value, seen = new WeakSet()) {
  if (typeof value === 'function') return '[fn]';
  if (value === undefined) return '[undefined]';
  if (value === null || typeof value !== 'object') return clonePrimitive(value);
  if (seen.has(value)) return '[circular]';
  const tag = tagOf.call(value);
  if (isDate(value, tag)) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  if (isNodeLike(value)) return `[node ${value.nodeName}]`;
  seen.add(value);
  const out = cloneObject(value, tag, seen);
  seen.delete(value);
  return out;
}

/** @typedef {import('./types').ApiCall} ApiCall */
/** @typedef {import('./types').FakeApi} FakeApi */

/**
 * A fake window.api. Every property is a function that records {method, args}.
 * - `results[method]` is what a call returns: a function is called with the
 *   args and its return used (use it for Promises made per call, or computed
 *   answers); any other value (a plain value or a Promise) is returned as is.
 * - A method with no canned result returns `Promise.resolve(defaultResult)`
 *   (most preload members are ipcRenderer.invoke), or the value itself with
 *   `promiseByDefault: false`.
 * - on* methods (`onTerminalData(listener)`) store the listener and return an
 *   unsubscribe function, unless a result is canned for them.
 * - Namespaces work: `api.licenseDocuments.onShow(fn)` is the method
 *   'licenseDocuments.onShow' (for results, calls and emit).
 * @param {import('./types').FakeApiOptions} [options]
 * @returns {FakeApi}
 */
function createFakeApi({ results = {}, defaultResult = undefined, promiseByDefault = true } = {}) {
  const canned = new Map(Object.entries(results));
  /** @type {ApiCall[]} */
  const calls = [];
  /** @type {Map<string, Listener[]>} */
  const subs = new Map();
  /** @type {Map<string, Listener>} */
  const fns = new Map();

  /** @returns {Listener} */
  function member(/** @type {string} */ method) {
    const made = fns.get(method);
    if (made) return made;
    const fn = function (/** @type {unknown[]} */ ...args) {
      if (!DIAGNOSTICS.has(method)) calls.push({ method, args: args.map((a) => cloneArg(a)) });
      if (canned.has(method)) {
        const result = canned.get(method);
        return isFn(result) ? result(...args) : result;
      }
      const listener = args[0];
      if (SUBSCRIPTION.test(method) && isFn(listener)) {
        const list = subs.get(method) || [];
        list.push(listener);
        subs.set(method, list);
        return () => {
          const now = subs.get(method) || [];
          const at = now.indexOf(listener);
          if (at >= 0) now.splice(at, 1);
        };
      }
      return promiseByDefault ? Promise.resolve(defaultResult) : defaultResult;
    };
    // A namespace of the preload (api.licenseDocuments.onShow) is a member of
    // its own, recorded as 'licenseDocuments.onShow'.
    const proxy = new Proxy(fn, {
      get(target, prop) {
        if (typeof prop !== 'string' || prop === 'then' || prop === 'toJSON') return undefined;
        if (prop in Object(Reflect.getPrototypeOf(target))) return Reflect.get(target, prop);
        return member(`${method}.${prop}`);
      },
    });
    fns.set(method, proxy);
    return proxy;
  }

  /** @type {FakeApi['api']} */
  const api = new Proxy(
    {},
    {
      get(_target, prop) {
        // Not a thenable, not a primitive: `await api` and `${api}` stay sane.
        if (typeof prop !== 'string' || prop === 'then' || prop === 'toJSON') return undefined;
        return member(prop);
      },
      has(_target, prop) {
        return typeof prop === 'string' && prop !== 'then';
      },
    },
  );

  return {
    api,
    calls,
    emit(method, ...args) {
      const list = [...(subs.get(method) || [])];
      for (const listener of list) listener(...args);
      return list.length;
    },
    listeners: (method) => [...(subs.get(method) || [])],
    setResult(method, result) {
      canned.set(method, result);
    },
    take() {
      return calls.splice(0, calls.length);
    },
    clear() {
      calls.length = 0;
    },
  };
}

module.exports = { createFakeApi, cloneArg };
