// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R23g: @xterm/addon-fit as a stand-in over the page's global (testing/xterm-globals.js says why): `new FitAddon(...)` makes the page's, as the bare name did.
/** @type {(name: string) => import('./types').PageNamespace} */
const read = (name) => (typeof window !== 'undefined' && Reflect.get(window, name) !== undefined ? Reflect.get(window, name) : globalThis.eval('typeof ' + name + " === 'undefined' ? undefined : " + name));
/** @type {() => import('./types').PageGlobal} */
const pageFitAddon = () => (read('FitAddon') || {})['FitAddon'];
/** @type {import('./types').Constructing} */
const reflect = Reflect;
export const FitAddon = new Proxy(function () {}, {
  construct(_target, /** @type {unknown[]} */ args) {
    return reflect.construct(pageFitAddon(), args);
  },
  get(_target, key) {
    const real = pageFitAddon();
    return real == null ? undefined : real[key];
  },
});
