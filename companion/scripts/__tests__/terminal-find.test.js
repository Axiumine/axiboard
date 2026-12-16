/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal page's find (scripts/build-terminal-html.mjs): the search addon
// is in the page, and the bridge drives it as the app's find bar asks. The
// page is the one `npm install` built (src/terminal/terminal-html.generated.ts).
const { TERMINAL_HTML } = require('../../src/terminal/terminal-html.generated');

test('the page carries the search addon and the find calls', () => {
  expect(TERMINAL_HTML).toContain('new SearchAddon.SearchAddon()');
  expect(TERMINAL_HTML).toContain('allowProposedApi: true');
  for (const call of ['find: function (query, options, colors)', 'findNext: function (direction)', 'clearFind: function ()']) {
    expect(TERMINAL_HTML).toContain(call);
  }
  expect(TERMINAL_HTML).toContain("post({ type: 'find', count: e.resultCount, current: e.resultIndex + 1");
});

test('the page\'s scripts parse', () => {
  const scripts = [...TERMINAL_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  expect(scripts.length).toBe(5);
  // Parsed, not run: a syntax error in the bridge would leave the terminal blank.
  for (const script of scripts) expect(() => new Function(script)).not.toThrow();
});
