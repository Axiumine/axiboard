// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Show me where" points and never acts: nothing it loads, however far away,
// leads to the mouse or the keyboard, and what the app gives it to see and to
// draw with can do nothing else.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { build } = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
/** All that a module of the app loads as it runs, types left out, as paths from the root. */
async function loadedBy(file) {
  const { metafile } = await build({
    absWorkingDir: ROOT,
    entryPoints: [file],
    bundle: true,
    write: false,
    metafile: true,
    platform: 'node',
    packages: 'external',
    logLevel: 'silent',
    tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
    outdir: 'nowhere',
  });
  return Object.keys(metafile.inputs);
}
/** What acts, or speaks to what does. */
const ACTS = /^src\/(main\/(hands|screen-control)\/|main\/screen\/mac-program|workers\/screen-hands)/;
/** Of those, what only reads: the list of the apps that are never touched, and whether two pictures show the same. */
const ONLY_READ = new Set(['src/main/hands/never.ts', 'src/main/hands/never-apps.json', 'src/main/screen-control/same-place.ts']);
const leadsToHands = (files) => files.filter((file) => ACTS.test(file) && !ONLY_READ.has(file));

test('nothing that "show me where" loads leads to the mouse or the keyboard', async () => {
  for (const file of ['show-where', 'in-front', 'find-place', 'check-request', 'place-marks', 'question', 'where-request']) {
    const loaded = await loadedBy(`src/main/show-where/${file}.ts`);
    assert.ok(loaded.includes(`src/main/show-where/${file}.ts`));
    assert.deepEqual(leadsToHands(loaded), []);
  }
});

test('the same look at what does a step on the screen finds them', async () => {
  const found = leadsToHands(await loadedBy('src/main/app/screen-control-wiring.ts'));
  assert.ok(found.includes('src/main/screen-control/control.ts'), 'or the test above proves nothing');
});
