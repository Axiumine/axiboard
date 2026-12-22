// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Remote's Mac build (companion/desktop/scripts/sign-mac.mjs): signed and notarized as Axiboard's is.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');

const REMOTE = path.join(__dirname, '../companion/desktop');
const installed = existsSync(path.join(REMOTE, 'node_modules/@electron/osx-sign'));

test('Axiboard Remote signs and notarizes as Axiboard does, through the osx-sign of its own package', { skip: !installed }, async () => {
  const wrapper = await import('../companion/desktop/scripts/sign-mac.mjs');
  const root = await import('../scripts/sign-mac.mjs');
  assert.equal(wrapper.artifactBuildCompleted, root.artifactBuildCompleted);
  const { AXIBOARD_RELEASE_BUILD, APPLE_API_KEY } = process.env;
  delete process.env.AXIBOARD_RELEASE_BUILD;
  delete process.env.APPLE_API_KEY;
  try {
    await assert.rejects(wrapper.sign({ platform: 'darwin' }), /Path to application must be specified/);
  } finally {
    if (AXIBOARD_RELEASE_BUILD !== undefined) process.env.AXIBOARD_RELEASE_BUILD = AXIBOARD_RELEASE_BUILD;
    if (APPLE_API_KEY !== undefined) process.env.APPLE_API_KEY = APPLE_API_KEY;
  }
  const build = require('../companion/desktop/package.json').build;
  assert.equal(build.mac.sign, './scripts/sign-mac.mjs');
  assert.equal(build.artifactBuildCompleted, './scripts/sign-mac.mjs');
  assert.equal(build.mac.notarize, undefined);
});
