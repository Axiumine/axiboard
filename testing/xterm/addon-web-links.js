// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R23g: @xterm/addon-web-links as a stand-in over the page's global (testing/xterm-globals.js says why): `new WebLinksAddon(...)` makes the page's, as the bare name did.
const read = name => (typeof window !== 'undefined' && window[name] !== undefined ? window[name] : globalThis.eval('typeof ' + name + " === 'undefined' ? undefined : " + name));
const pageWebLinksAddon = () => (read("WebLinksAddon") || {})["WebLinksAddon"];
export const WebLinksAddon = new Proxy(function () {}, {
  construct(_target, args) { return Reflect.construct(pageWebLinksAddon(), args); },
  get(_target, key) { const real = pageWebLinksAddon(); return real == null ? undefined : real[key]; },
});
