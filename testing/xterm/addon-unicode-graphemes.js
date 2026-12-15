// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R23g: @xterm/addon-unicode-graphemes as a stand-in over the page's global (testing/xterm-globals.js says why): `new UnicodeGraphemesAddon(...)` makes the page's, as the bare name did.
const read = name => (typeof window !== 'undefined' && window[name] !== undefined ? window[name] : globalThis.eval('typeof ' + name + " === 'undefined' ? undefined : " + name));
const pageUnicodeGraphemesAddon = () => (read("UnicodeGraphemesAddon") || {})["UnicodeGraphemesAddon"];
export const UnicodeGraphemesAddon = new Proxy(function () {}, {
  construct(_target, args) { return Reflect.construct(pageUnicodeGraphemesAddon(), args); },
  get(_target, key) { const real = pageUnicodeGraphemesAddon(); return real == null ? undefined : real[key]; },
});
