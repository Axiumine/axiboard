// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The modules of the Overview that hold types alone, and the ones of its answers to the phone: nothing of them reaches an
// app when it runs. Node's own type stripping loads each as it is on disk, and finds nothing to export.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');

const SHARED = path.join(__dirname, '../shared/src');
const SOURCES = ['activity', 'factory', 'files', 'forge', 'git', 'knowledge', 'plan', 'project', 'queue', 'sessions'];
const FILES = [...SOURCES.map((name) => `overview/sources-${name}.ts`), 'overview/types.ts', 'overview/widget.ts', 'remote/dto-overview.ts', 'remote/dto-issues.ts', 'remote/dto-merge-queue.ts'];

/** What Node adds by itself to a module it reads as CommonJS. */
const NODE_OWN = ['default', 'module.exports'];

test('the modules of types export no value', () => {
  const urls = FILES.map((file) => pathToFileURL(path.join(SHARED, file)).href);
  const script = `Promise.all(${JSON.stringify(urls)}.map(url => import(url))).then(all => console.log(JSON.stringify(all.map(Object.keys))))`;
  const run = spawnSync(process.execPath, ['-e', script], { cwd: SHARED, env: { ...process.env, NODE_OPTIONS: '' }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const names = JSON.parse(run.stdout).map((all) => all.filter((name) => !NODE_OWN.includes(name)));
  assert.deepEqual(
    names,
    FILES.map(() => []),
  );
});
