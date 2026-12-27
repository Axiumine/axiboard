// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R23g: @xterm/xterm as a stand-in over the page's global (testing/xterm-globals.js says why): `new Terminal(...)` makes the page's, as the bare name did.
/** @type {(name: string) => import('./types').PageGlobal} */
const read = (name) => (typeof window !== 'undefined' && Reflect.get(window, name) !== undefined ? Reflect.get(window, name) : globalThis.eval('typeof ' + name + " === 'undefined' ? undefined : " + name));
/** @type {() => import('./types').PageGlobal} */
const pageTerminal = () => read('Terminal');
/** @type {import('./types').Constructing} */
const reflect = Reflect;
export const Terminal = new Proxy(function () {}, {
  construct(_target, /** @type {unknown[]} */ args) {
    return reflect.construct(pageTerminal(), args);
  },
  get(_target, key) {
    const real = pageTerminal();
    return real == null ? undefined : real[key];
  },
});
