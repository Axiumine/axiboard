// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { isTestPackage, applyTestPackage, defaultProjectsRootName } = require(srcPaths.file('test-package'));

const HOME = path.join(path.sep, 'home', 'someone');

test('a test package is told by the "-test" of its executable', () => {
  assert.equal(isTestPackage('/opt/Axiboard-Test/axiboard-test'), true);
  assert.equal(isTestPackage('/opt/Axiboard-Test/axiboard-test.exe'), true);
  assert.equal(isTestPackage('/opt/Axiboard/axiboard'), false);
  // `electron .` runs the source: that is not a test package.
  assert.equal(isTestPackage('/repo/node_modules/electron/dist/electron'), false);
});

test('a test package gets its own data folder, unless AXIBOARD_DATA_DIR names one', () => {
  const env = {};
  applyTestPackage(env, '/opt/Axiboard-Test/axiboard-test', HOME);
  assert.equal(env.AXIBOARD_DATA_DIR, path.join(HOME, '.axiboard-test'));

  const named = { AXIBOARD_DATA_DIR: '/somewhere/else' };
  applyTestPackage(named, '/opt/Axiboard-Test/axiboard-test', HOME);
  assert.equal(named.AXIBOARD_DATA_DIR, '/somewhere/else');
});

test('the production app and a dev run keep the data folder they had', () => {
  const production = {};
  applyTestPackage(production, '/opt/Axiboard/axiboard', HOME);
  assert.equal(production.AXIBOARD_DATA_DIR, undefined);

  const dev = { AXIBOARD_DATA_DIR: path.join(HOME, '.axiboard-dev') };
  applyTestPackage(dev, '/repo/node_modules/electron/dist/electron', HOME);
  assert.equal(dev.AXIBOARD_DATA_DIR, path.join(HOME, '.axiboard-dev'));
});

test('a test package creates its projects in ~/Axiboard-test', () => {
  assert.equal(defaultProjectsRootName('/opt/Axiboard-Test/axiboard-test'), 'Axiboard-test');
  assert.equal(defaultProjectsRootName('/opt/Axiboard/axiboard'), 'Axiboard');
});
