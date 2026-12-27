// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// command-docs-refresh.ts with a catalog of its own: sources that are not fetched, a source with no address, nothing
// packed to compare with, and a cache folder that cannot be written.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDocsRefresher } = require(srcPaths.file('command-docs-refresh'));

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'docs-refresh-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A catalog with one CLI, `x`, with three sources: one to fetch, one only the build can make, one with no address. */
function fakeCatalog({ addressOf = (source) => source.url } = {}) {
  const built = [];
  const catalog = {
    parserHash: () => 'parser-1',
    commandsOf: (cli) => (cli === 'x' ? { SOURCES: [{ id: 'page', url: 'https://docs.example.com/page' }, { id: 'built', url: 'https://docs.example.com/built', buildOnly: true }, { id: 'none' }] } : null),
    sourceUrl: (cli, source) => addressOf(source),
    samePages: () => false,
    buildCli: (cli, pages) => {
      built.push(pages);
      return { parser: 'parser-1', generatedAt: '2026-11-25T00:00:00.000Z', entries: [{ id: 'a' }, { id: 'b' }] };
    },
  };
  return { catalog, built };
}

const NOW = Date.UTC(2026, 10, 25, 8);
const serving = (asked) => async (url) => {
  asked.push(url);
  return { ok: true, status: 200, text: async () => `text of ${url}` };
};

test('only the sources with an address that the build does not make are fetched, and with nothing packed the pages are kept', async (t) => {
  const cacheDir = tempDir(t);
  const { catalog, built } = fakeCatalog();
  const asked = [];
  const emitted = [];
  const refresher = createDocsRefresher({ cacheDir, catalog, fetchImpl: serving(asked), emit: (...args) => emitted.push(args), now: () => NOW });
  assert.equal(await refresher.maybeRefresh('x'), 'updated');
  assert.deepEqual(asked, ['https://docs.example.com/page']);
  assert.deepEqual(built, [{ page: 'text of https://docs.example.com/page' }]);
  assert.deepEqual(emitted, [['command-catalog-updated', { cli: 'x' }]]);
  assert.equal(refresher.current('x').entries.length, 2);
  assert.equal(await refresher.maybeRefresh('nope'), 'skipped');
});

test('a source that has no address for the version fails the refresh, which waits for tomorrow', async (t) => {
  const { catalog } = fakeCatalog({ addressOf: () => null });
  const asked = [];
  const refresher = createDocsRefresher({ cacheDir: tempDir(t), catalog, fetchImpl: serving(asked), now: () => NOW });
  assert.equal(await refresher.maybeRefresh('x'), 'failed');
  assert.deepEqual(asked, []);
  assert.equal(await refresher.maybeRefresh('x'), 'fresh');
});

test('a cache folder that cannot be made does not stop the refresh: the new pages are used for this run', async (t) => {
  const dir = tempDir(t);
  const blocker = path.join(dir, 'a-file');
  fs.writeFileSync(blocker, 'x');
  const { catalog } = fakeCatalog();
  const refresher = createDocsRefresher({ cacheDir: path.join(blocker, 'cache'), catalog, fetchImpl: serving([]), now: () => NOW });
  assert.equal(await refresher.maybeRefresh('x'), 'updated');
  assert.equal(refresher.current('x').entries.length, 2);
  assert.equal(fs.existsSync(path.join(blocker, 'cache')), false);
});

test('without a cache folder the parts are kept in memory only, and the version of the CLI goes to the parser', async () => {
  const { catalog } = fakeCatalog();
  const options = [];
  const build = catalog.buildCli;
  catalog.buildCli = (cli, pages, given) => {
    options.push(given);
    return build(cli, pages);
  };
  const refresher = createDocsRefresher({ catalog, fetchImpl: serving([]), versionOf: () => '1.2.3', now: () => NOW });
  assert.equal(await refresher.maybeRefresh('x'), 'updated');
  assert.equal(options[0].version, '1.2.3');
  assert.equal(refresher.current('x').entries.length, 2);
});
