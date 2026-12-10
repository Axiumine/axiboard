// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The test seam of a module's page dependencies. A module that used to reach
// page globals by name (selectedProject, showContextMenu...) now imports them
// and calls them through an exported `pageDeps` object (the page: the imports
// themselves). A test that stubbed such a global on a window, a vm context or
// globalThis binds the seam to where the stub lives: each function of the seam
// then calls that object's function of the same name when it has one (looked
// up at each call, so a stub set later is heard) and the module's own import
// when it has none; a stub that is null says the page lacks it (the property reads undefined). An entry marked `isValue` (page-deps.ts: `value(() => X)`)
// stands for an object, not a function: the test's object of that name is its
// result. Binding twice only moves where the stubs are looked up.

const BOUND = Symbol('pageDepsBound');

/**
 * @param {Record<string | symbol, any>} deps a module's `pageDeps`
 * @param {() => any} [source] the object holding the test's stubs, read at each call (default: globalThis)
 * @returns {() => void} puts the seam back
 */
function bindPageDeps(deps, source = () => globalThis) {
  if (!deps[BOUND]) {
    const originals = { ...deps };
    /** @type {{ source: () => any, originals: Record<string, Function> }} */
    const state = { source, originals };
    Object.defineProperty(deps, BOUND, { value: state, configurable: true, enumerable: false });
    for (const key of Object.keys(originals)) {
      const isValue = !!(/** @type {any} */ (originals[key]).isValue);
      // A getter, so that a name the page lacks (a stub that is null) reads as undefined, as a missing global did.
      Object.defineProperty(deps, key, {
        configurable: true,
        enumerable: true,
        get() {
          const holder = state.source();
          const stub = holder ? holder[key] : undefined;
          if (stub === null) return undefined;
          // A value entry (PICONS...) is the object a test put under that name, not a function to call.
          if (isValue) return stub !== undefined ? () => stub : state.originals[key];
          return typeof stub === 'function' ? stub : state.originals[key];
        },
        set(value) { state.originals[key] = value; },
      });
    }
  } else {
    deps[BOUND].source = source;
  }
  return () => {
    const state = deps[BOUND];
    if (!state) return;
    for (const key of Object.keys(state.originals)) Object.defineProperty(deps, key, { value: state.originals[key], configurable: true, enumerable: true, writable: true });
    delete deps[BOUND];
  };
}

/**
 * A source for bindPageDeps: the test's holder, and for a name it lacks the entry of `fallbacks`, which stands for a
 * page without that module (no layout, no icons...): what the module's own code did before it imported its helpers.
 * @param {() => any} holder
 * @param {Record<string, unknown>} fallbacks
 * @returns {() => any}
 */
function pageLacking(holder, fallbacks) {
  return () => {
    const target = holder();
    return new Proxy(target, { get: (t, key) => (t[key] !== undefined ? t[key] : fallbacks[/** @type {string} */ (key)]) });
  };
}

module.exports = { bindPageDeps, pageLacking };
