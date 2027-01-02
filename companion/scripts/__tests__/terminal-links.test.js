/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links of the terminal page (scripts/build-terminal-html.mjs): the page carries the finder the desktop shares
// (shared/src/terminal-text-links.ts) and tells the app what was tapped. The page is the one `npm install` built.
const { TERMINAL_HTML } = require('../../src/terminal/terminal-html.generated');

const scripts = [...TERMINAL_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

test('the finder in the page tells a web address, an interface and a file apart', () => {
  const script = scripts.find((one) => one.includes('TerminalTextLinks ='));
  const links = new Function(`${script};return TerminalTextLinks;`)();
  expect(links.findTextLinks('https://example.com/a axiboard-ui://aB3dE6gH9j src/app.ts:12').map(({ kind, target }) => [kind, target])).toEqual([
    ['web', 'https://example.com/a'],
    ['ui', 'aB3dE6gH9j'],
    ['file', 'src/app.ts:12'],
  ]);
  for (const call of ['textLinkAt', 'textLinksAt', 'linkOfAddress']) expect(typeof links[call]).toBe('function');
});

test('the page tells each kind to the app, and asks before a hyperlink opens a web page', () => {
  for (const words of ["post({ type: 'file', reference: link.target })", "post({ type: 'ui', id: link.target })", "post({ type: 'web', url: link.target, asks: !!asks })", 'openLink(TerminalTextLinks.linkOfAddress(address), true)']) {
    expect(TERMINAL_HTML).toContain(words);
  }
});
