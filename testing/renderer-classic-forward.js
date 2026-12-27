// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The source text renderer-classic.js puts in its test bundles: what a bare context lacks, how a page global is
// read by its name, and the double of app/shell/state.ts.

/**
 * What these bundles reach at load in a bare vm context (as testing/forward-globals.js's buildClassic gives them):
 * the real page modules behind the stand-ins bring react-dom/server, which wants MessageChannel and TextEncoder.
 */
const FORWARD_POLYFILLS = `if (typeof MessageChannel === 'undefined') globalThis.MessageChannel = class { constructor() { this.port1 = {}; this.port2 = { postMessage() {} }; } };
if (typeof TextEncoder === 'undefined') globalThis.TextEncoder = class { encode(text) { return Uint8Array.from(unescape(encodeURIComponent(String(text))), (c) => c.charCodeAt(0)); } };
`;

// What a forwarded name is, in the bundle (see PAGE_GLOBAL_IMPORTS).
const FORWARD_HELPERS = `const g = globalThis;
// A page global by its bare name, as the classic scripts found it: a property of the global object or a lexical
// global (a test page's \`let cachedProjects\`), read and written in the context's global scope (indirect eval).
function read(name) {
  if (typeof name !== 'string') return undefined;
  return (0, eval)('typeof ' + name + " === 'undefined' ? undefined : " + name);
}
function write(name, value) {
  g.__axPageGlobalValue = value;
  try { (0, eval)(name + ' = __axPageGlobalValue'); } finally { delete g.__axPageGlobalValue; }
}
function path(get) {
  return new Proxy(function () {}, {
    apply(_t, self, args) { const f = get(); return typeof f === 'function' ? Reflect.apply(f, self, args) : undefined; },
    get(_t, key) {
      const o = get();
      if (o != null) { const v = o[key]; return typeof v === 'function' && typeof o === 'object' ? v.bind(o) : v; }
      return path(() => { const p = get(); return p == null ? undefined : p[key]; });
    },
  });
}
function fwd(name) {
  const v = read(name);
  if (v !== undefined && typeof v !== 'function') return v;
  return path(() => read(name));
}
function objectOf(prefix) {
  const global = key => (typeof key !== 'string' ? key : prefix ? prefix + key[0].toUpperCase() + key.slice(1) : key);
  return new Proxy({}, {
    get(_t, key) { return read(global(key)); },
    has(_t, key) { return read(global(key)) !== undefined; },
  });
}
function live(name) {
  return new Proxy({}, {
    get(_t, key) { const o = read(name); const v = o[key]; return typeof v === 'function' ? v.bind(o) : v; },
    set(_t, key, value) { read(name)[key] = value; return true; },
    has(_t, key) { return key in read(name); },
  });
}
`;

/** app/shell/state.ts's exports that read the context's globals (the rest are the real module's). @type {Record<string, string>} */
const STATE_DOUBLE = {
  app: 'new Proxy({}, { get: (_t, key) => read(key), set: (_t, key, value) => { write(key, value); return true; } })',
  sessionMap: "() => read('sessionMap')",
  el: 'name => read(name)',
  projectWindow: "() => read('PROJECT_WINDOW') ?? null",
  sessionWindow: "() => read('SESSION_WINDOW') ?? null",
  openSessions: "live('openSessions')",
  pendingSessions: "live('pendingSessions')",
  searchExcluded: "live('searchExcluded')",
  attentionSessions: "live('attentionSessions')",
  responseReadySessions: "live('responseReadySessions')",
  sessionBusyState: "live('sessionBusyState')",
  sessionSubagentState: "live('sessionSubagentState')",
  sessionEventTimes: "live('sessionEventTimes')",
  ideLostSessions: "live('ideLostSessions')",
};

module.exports = { FORWARD_POLYFILLS, FORWARD_HELPERS, STATE_DOUBLE };
