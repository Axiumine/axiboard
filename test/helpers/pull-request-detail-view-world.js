// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What pull-request-detail-view.test.js and pull-request-detail-view-merge-box.test.js share.

const srcPaths = require('../../testing/paths');
const { JSDOM } = require('jsdom');
// R23g: the editor, marked and DOMPurify are the names on the test's window: the registry the modules ask reads them there.
require('../../testing/page-names/app/page-vendors-window.ts');

const MODULES = ['tab.tsx', 'markdown.ts', 'detail.tsx'].map((name) => srcPaths.file(`src/renderer/views/pull-requests/${name}`));
let loaded = null;

/** Points globalThis[name] at `value`. */
function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true, enumerable: true });
}

function loadContext(extra = {}) {
  const icon = (name) => () => `<svg data-icon="${name}"></svg>`;
  const stored = new Map();
  const win = new JSDOM('<!doctype html><body></body>').window;
  Object.assign(
    win,
    {
      api: {},
      escapeHtml: (str) => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
      pathBasename: (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || '',
    },
    extra.window || {},
  );
  setGlobal('window', win);
  setGlobal('document', win.document);
  setGlobal('PICONS', new Proxy({}, { get: (_t, name) => icon(name) }));
  setGlobal('localStorage', { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)) });
  // The *Html builders are the production components drawn as static markup (testing/pull-requests-detail-html.tsx).
  if (!loaded) loaded = Object.assign({}, ...MODULES.map((file) => require(file)), require('../../testing/pull-requests-detail-html.tsx'));
  return loaded;
}

/** A stand-in for DOMPurify that records what it was given and marks what it returns. */
function fakePurify() {
  const calls = [];
  return {
    calls,
    hooks: [],
    addHook(name) {
      this.hooks.push(name);
    },
    sanitize(html, options) {
      calls.push({ html, options });
      return `[clean]${html}[/clean]`;
    },
  };
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const NOW = new Date('2026-01-10T12:00:00Z');

function message(extra = {}) {
  return {
    kind: 'comment',
    id: 'IC_1',
    url: 'https://github.com/acme/widgets/pull/7#issuecomment-1',
    author: 'dev-two',
    avatar: 'https://avatars.example.com/u/2?v=4',
    association: 'MEMBER',
    body: 'Looks **good**',
    bodyHtml: '<p>Looks <strong>good</strong></p>',
    createdAt: '2026-01-09T12:00:00Z',
    editedAt: null,
    mine: true,
    can: { update: true, delete: true, minimize: false, react: true },
    minimized: null,
    reactions: [
      { content: 'THUMBS_UP', count: 2, mine: true },
      { content: 'EYES', count: 1, mine: false },
    ],
    ...extra,
  };
}

function freshD(ctx, extra = {}) {
  return Object.assign(ctx.prdState({ detail: new Map(), drafts: new Map() }, { number: 7 }), extra);
}

const PR = { number: 7, title: 'Add widgets', state: 'OPEN', isDraft: false, author: 'dev-one', base: 'main', head: 'feature', comments: 3, commitCount: 2, changedFiles: 4, checks: 'FAILURE' };

module.exports = { loadContext, fakePurify, plain, NOW, message, freshD, PR };
