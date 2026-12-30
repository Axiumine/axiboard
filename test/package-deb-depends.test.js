// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the deb of the app depends on. A list of ours replaces electron-builder's own, so it holds all of that one, and
// the sound and graphics buffer libraries Electron does not start without, which electron-builder leaves out.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const pkg = require('../package.json');

// electron-builder's own list, at the version that builds the app.
const builder = createRequire(require.resolve('electron-builder'));
const FpmTarget = builder('app-builder-lib/out/targets/FpmTarget').default;

test('the deb keeps every dependency electron-builder gives one, and adds the sound library', () => {
  const { depends } = pkg.build.deb;
  const theirs = FpmTarget.prototype.getDefaultDepends.call(null, 'deb');
  assert.ok(theirs.length > 0);
  const dropped = theirs.filter((name) => !depends.includes(name));
  assert.deepEqual(dropped, []);
  // By its new name first: Debian 13 and Ubuntu 24.04 have libasound2t64, older systems only libasound2. apt does not
  // choose by itself between the packages that provide a name, so the new one is named.
  assert.ok(depends.includes('libasound2t64 | libasound2'));
});

// "apt-get install --no-install-recommends" on Debian 12 and 13 brings it by no other dependency.
test('the deb depends on the graphics buffer library', () => {
  assert.ok(pkg.build.deb.depends.includes('libgbm1'));
});
