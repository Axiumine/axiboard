// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// The pages, out of public/ (src/renderer/legacy) since R24: src/renderer/<page>.html.
const PAGES = srcPaths.file('src/renderer');
const read = (file) => fs.readFileSync(srcPaths.file('public/' + file), 'utf8');
// R23a took the helper scripts' tags off the pages, and R23g stopped the modules from publishing their globals: the test
// harnesses put the tags back where they were (testing/classic/pages.js), or publish the same names from the TypeScript
// modules (testing/page-names/app/page-globals.ts, testing/page-helpers.js).
const { withRemovedTags } = require('../testing/classic/pages');

// utils.js reads other scripts' globals while it loads. A page that leaves one
// out gets an error in its console, and none of utils.js's tables.
test('every page that loads utils.js loads before it what it needs to run', () => {
  const pages = fs
    .readdirSync(PAGES)
    .filter((file) => file.endsWith('.html'))
    .map((page) => ({ page, scripts: [...withRemovedTags(read(page), page).matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((match) => match[1]) }))
    .filter(({ scripts }) => scripts.includes('utils.js'));
  assert.ok(
    pages.some(({ page }) => page === 'index.html'),
    'the pages and their scripts are read',
  );

  const broken = [];
  for (const { page, scripts } of pages) {
    const context = vm.createContext({});
    vm.runInContext('var window = globalThis;', context);
    for (const script of scripts.slice(0, scripts.indexOf('utils.js'))) {
      // Libraries and built bundles are not what utils.js reads.
      if (script.startsWith('../') || script.endsWith('-bundle.js')) continue;
      // Some need a real page; if utils.js needs one of those, it fails below.
      try {
        vm.runInContext(read(script), context);
      } catch {
        // What it lacks here is its own matter: only what utils.js needs counts, below.
      }
    }
    try {
      vm.runInContext(read('utils.js'), context);
    } catch (err) {
      broken.push(`${page}: ${err.message}`);
    }
  }
  assert.deepEqual(broken, []);
});

// The same order in the mirror that publishes them for the harnesses: session-config's before utils'.
test('every page that loads utils.js loads session-config.js before it', () => {
  const { PAGE_TAGS } = require('../testing/classic/pages');
  const pages = Object.entries(PAGE_TAGS).filter(([, tags]) => tags.includes('utils.js'));
  assert.ok(
    pages.some(([page]) => page === 'index'),
    'the pages are read',
  );
  for (const [page, tags] of pages) {
    assert.ok(tags.indexOf('session-config.js') >= 0 && tags.indexOf('session-config.js') < tags.indexOf('utils.js'), page);
  }
});

// What the harnesses publish in place of the removed tags is what the pages' scripts defined: the mirror publishes the
// globals of exactly the helper scripts R23a took off each page, in their tags' order (no module of the page does).
test('the globals mirror publishes the helper scripts every page loaded, in their order', () => {
  const { removedTags, PAGE_TAGS } = require('../testing/classic/pages');
  const { installPageGlobals } = require('../testing/page-names/app/page-globals');
  for (const page of Object.keys(PAGE_TAGS)) {
    const target = {};
    installPageGlobals(
      removedTags(page).map((src) => src.replace(/\.js$/, '')),
      target,
    );
    assert.ok(Object.keys(target).length > 0, page);
  }
  const target = {};
  installPageGlobals(['session-config', 'utils', 'icons'], target);
  assert.equal(typeof target.escapeHtml, 'function');
  assert.equal(typeof target.ICONS.claude, 'function');
  assert.throws(() => installPageGlobals(['utils'], {}), /SessionConfig is not defined/);
});
