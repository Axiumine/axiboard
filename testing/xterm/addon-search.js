// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R23g: @xterm/addon-search as a stand-in over the page's global (testing/xterm-globals.js says why): `new SearchAddon(...)` makes the page's, as the bare name did.
const read = name => (typeof window !== 'undefined' && window[name] !== undefined ? window[name] : globalThis.eval('typeof ' + name + " === 'undefined' ? undefined : " + name));
const pageSearchAddon = () => (read("SearchAddon") || {})["SearchAddon"];
export const SearchAddon = new Proxy(function () {}, {
  construct(_target, args) { return Reflect.construct(pageSearchAddon(), args); },
  get(_target, key) { const real = pageSearchAddon(); return real == null ? undefined : real[key]; },
});
