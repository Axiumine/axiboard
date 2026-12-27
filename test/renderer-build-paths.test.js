// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages are in out/renderer, two folders under node_modules: what the sources name
// as ../node_modules/ is relinked as the pages are built (vite.config.mts), the folder
// of the file icons in shared/ too.
// Run: node testing/run-node-tests.mjs test/renderer-build-paths.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('the build relinks the folder of the file icons to where the pages are', async () => {
  const { default: config } = await import('../vite.config.mts');
  const plugin = config.plugins.flat().find((p) => p?.name === 'relink-shared-paths');
  const file = path.join(ROOT, 'shared', 'src', 'file-icons.ts');
  const result = plugin.transform(fs.readFileSync(file, 'utf8'), file);
  const base = /ICON_BASE = '([^']+)'/.exec(result?.code ?? '')?.[1];
  assert.equal(base, '../../node_modules/material-icon-theme/icons/');
  assert.ok(fs.existsSync(path.join(ROOT, 'out', 'renderer', base, 'javascript.svg')));
});
