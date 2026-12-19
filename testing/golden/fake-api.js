// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// fake-api.js — a stand-in for the preload's window.api that records every call.
'use strict';

const SUBSCRIPTION = /(^|\.)on[A-Z]\w*$/;
// What the page tells the log about its own errors (app/report-error.ts) is a diagnostic, not a call the goldens pin: a scenario
// that makes the page throw (a test that changes the DOM under React) would record it in every step.
// The Factory tab tells the project's tab bar how many jobs wait for the user (views/factory/FactoryTabLabel.tsx): its reads are not
// what a project page's goldens pin either.
const DIAGNOSTICS = new Set(['reportPageError', 'getFactoryState', 'onFactoryChanged']);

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
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'bigint') return `${value}n`;
    if (typeof value === 'symbol') return String(value);
    if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
    return value;
  }
  if (seen.has(value)) return '[circular]';
  const tag = Object.prototype.toString.call(value);
  if (tag === '[object Date]') return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  if (typeof value.nodeType === 'number' && typeof value.nodeName === 'string') return `[node ${value.nodeName}]`;
  seen.add(value);
  let out;
  if (Array.isArray(value)) out = value.map(v => cloneArg(v, seen));
  else if (tag === '[object Map]') out = [...value].map(([k, v]) => [cloneArg(k, seen), cloneArg(v, seen)]);
  else if (tag === '[object Set]') out = [...value].map(v => cloneArg(v, seen));
  else if (ArrayBuffer.isView(value)) out = Array.from(value);
  else {
    out = {};
    for (const key of Object.keys(value)) {
      if (value[key] !== undefined) out[key] = cloneArg(value[key], seen);
    }
  }
  seen.delete(value);
  return out;
}

/**
 * @typedef {{ method: string, args: unknown[] }} ApiCall
 * @typedef {object} FakeApi
 * @property {Record<string, Function>} api   the Proxy to install as window.api
 * @property {ApiCall[]} calls                every call, in order ({method, args} deep-cloned)
 * @property {(method: string, ...args: unknown[]) => number} emit  calls the listeners of an on* subscription; returns how many
 * @property {(method: string) => Function[]} listeners  the live listeners of an on* subscription
 * @property {(method: string, result: unknown) => void} setResult  sets or replaces a canned result
 * @property {() => ApiCall[]} take  returns the calls so far and clears them
 * @property {() => void} clear      forgets the calls (listeners and results stay)
 */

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
 * @param {{ results?: Record<string, unknown>, defaultResult?: unknown, promiseByDefault?: boolean }} [options]
 * @returns {FakeApi}
 */
function createFakeApi({ results = {}, defaultResult = undefined, promiseByDefault = true } = {}) {
  const canned = new Map(Object.entries(results));
  /** @type {ApiCall[]} */
  const calls = [];
  /** @type {Map<string, Function[]>} */
  const subs = new Map();
  const fns = new Map();

  function member(method) {
    if (fns.has(method)) return fns.get(method);
    const fn = function (...args) {
      if (!DIAGNOSTICS.has(method)) calls.push({ method, args: args.map(a => cloneArg(a)) });
      if (canned.has(method)) {
        const result = canned.get(method);
        return typeof result === 'function' ? result(...args) : result;
      }
      if (SUBSCRIPTION.test(method) && typeof args[0] === 'function') {
        const listener = args[0];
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
        if (prop in Function.prototype) return target[prop];
        return member(`${method}.${prop}`);
      },
    });
    fns.set(method, proxy);
    return proxy;
  }

  const api = new Proxy({}, {
    get(_target, prop) {
      // Not a thenable, not a primitive: `await api` and `${api}` stay sane.
      if (typeof prop !== 'string' || prop === 'then' || prop === 'toJSON') return undefined;
      return member(prop);
    },
    has(_target, prop) { return typeof prop === 'string' && prop !== 'then'; },
  });

  return {
    api,
    calls,
    emit(method, ...args) {
      const list = [...(subs.get(method) || [])];
      for (const listener of list) listener(...args);
      return list.length;
    },
    listeners: method => [...(subs.get(method) || [])],
    setResult(method, result) { canned.set(method, result); },
    take() { return calls.splice(0, calls.length); },
    clear() { calls.length = 0; },
  };
}

module.exports = { createFakeApi, cloneArg };
