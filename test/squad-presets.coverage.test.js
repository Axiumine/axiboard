// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/squad-presets.test.js leaves out of src/common/squad-presets.ts: CLI choices that are no object.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { squadLaunchPlan } = require(srcPaths.file('src/common/squad-presets.ts'));

test('a choice of CLIs that is null or not an object leaves every member its own CLI', () => {
  const own = squadLaunchPlan('pair', 'Fix it').map((member) => member.runtime);
  assert.deepEqual(own, ['claude', 'codex']);
  assert.deepEqual(
    squadLaunchPlan('pair', 'Fix it', null).map((member) => member.runtime),
    own,
  );
  assert.deepEqual(
    squadLaunchPlan('pair', 'Fix it', 'opencode').map((member) => member.runtime),
    own,
  );
});
