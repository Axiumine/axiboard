// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The source text renderer-classic.js puts in its test bundles: what a bare context lacks, how a page global is
// read by its name, the double of app/shell/state.ts, and the module that forwards one import to the page.
const { wholeModule } = require('./wire-classic');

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

/**
 * What the forwarding module of one import is made from: `real` the path that reaches the module itself, `listed` the
 * entries of page-global-imports.json for the importer, `marked` what the entries with a marker name, `state` whether
 * the module is app/shell/state.ts.
 * @typedef {{ real: string, listed: Set<string | undefined>, marked: (marker: string) => Map<string | undefined, string | undefined>, state: boolean }} Forwarding
 */

/** The lines of a forwarding module; an export is written once. */
function moduleLines() {
  const lines = [FORWARD_HELPERS];
  /** @type {Set<string>} */
  const done = new Set();
  const once = (/** @type {string} */ name, /** @type {string} */ line) => {
    if (!done.has(name)) {
      done.add(name);
      lines.push(line);
    }
  };
  return { lines, once };
}

/** What the export `name` is by how it is marked, or null for one that is not marked so. @param {Forwarding} how @param {string} name */
function forwardedValue({ listed, marked, state }, name) {
  const global = (/** @type {string} */ marker) => JSON.stringify(marked(marker).get(name) || name);
  if (state && name in STATE_DOUBLE) return String(STATE_DOUBLE[name]);
  if (listed.has(name)) return `fwd(${JSON.stringify(name)})`;
  // Marked `name(wrap) global`: the owner's hook around the page global `global` (wrapShowSession): in the
  // test's world it does what the classic script did, it replaces the global with the wrapped one.
  if (listed.has(`${name}(wrap)`)) return `wrap => write(${global('(wrap) ')}, wrap(read(${global('(wrap) ')})))`;
  // Marked `name(object)`: the owner's accessor of what an island published: the page's functions by name.
  if (listed.has(`${name}(object)`)) return '() => objectOf()';
  // Marked `name{} prefix`: an object whose members are the page globals `prefix` + the member's name.
  if (listed.has(`${name}{}`)) return `objectOf(${global('{} ')})`;
  // Marked `name(=) global`: the module's setter of the page variable `global` (setOverviewSearch).
  if (listed.has(`${name}(=)`)) return `value => write(${global('(=) ')}, value)`;
  // Marked `name()`: the module's getter of what was the page variable `name` (export function activeTaskView()).
  return listed.has(`${name}()`) ? `() => read(${global('() ')})` : null;
}

/** Writes the export `name`. @param {Forwarding} how @param {string} name @param {ReturnType<typeof moduleLines>} out */
function forwardName(how, name, { lines, once }) {
  const value = forwardedValue(how, name);
  if (value !== null) {
    once(name, `export const ${name} = ${value};`);
  } else if (how.listed.has(`${name}=`)) {
    // Marked `name=`: the context's global when it has one, else the real module's.
    lines.push(`import { ${name} as __real_${name} } from ${how.real};`);
    once(name, `export const ${name} = read(${JSON.stringify(name)}) !== undefined ? fwd(${JSON.stringify(name)}) : __real_${name};`);
  } else once(name, `export { ${name} } from ${how.real};`);
}

/**
 * Writes a namespace that was a page global object (window.SessionConfig), imported as `local`: each export is the global's member.
 * @param {Forwarding} how
 * @param {{ local: string, members: string[] }} namespace
 * @param {ReturnType<typeof moduleLines>} out
 */
function forwardNamespace({ real, listed }, { local, members }, { lines, once }) {
  if (!listed.has(local) && !listed.has(`${local}=`)) {
    lines.push(...wholeModule(real, members, listed));
    return;
  }
  for (const member of members) {
    once(
      member,
      `export const ${member} = (() => { const o = read(${JSON.stringify(local)}); const v = o == null ? undefined : o[${JSON.stringify(member)}]; return v !== undefined && typeof v !== 'function' ? v : new Proxy(function () {}, { apply(_t, self, args) { const ns = read(${JSON.stringify(local)}); const f = ns == null ? undefined : ns[${JSON.stringify(member)}]; return typeof f === 'function' ? Reflect.apply(f, self, args) : undefined; } }); })();`,
    );
  }
}

/**
 * The source of the forwarding module of one import. `names`: what is imported, as `imported:local` or 'default';
 * `members` gives the module's exports, for a namespace.
 * @param {Forwarding} how
 * @param {string[]} names
 * @param {() => string[]} members
 */
function forwardingModule(how, names, members) {
  const out = moduleLines();
  for (const entry of names) {
    if (entry === 'default') {
      out.once('default', `export { default } from ${how.real};`);
      continue;
    }
    const [name = '', local = ''] = entry.split(':');
    if (name === '*') forwardNamespace(how, { local, members: members() }, out);
    else forwardName(how, name, out);
  }
  return out.lines.join('\n');
}

module.exports = { FORWARD_POLYFILLS, STATE_DOUBLE, forwardingModule };
