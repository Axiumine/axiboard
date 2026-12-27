// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wait the software factory is given when main.ts builds it (src/main/app/factory-wiring.ts): git-ops.ts, github.ts
// and graph.ts try again, or look again, after it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { rig } = require('../testing/factory-wiring-rig');

const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

test('the wait of the app resolves once the time asked for has passed, and not before', async (t) => {
  const r = rig(t);
  const gitOpsPath = require.resolve(paths.file('src/main/factory/git-ops'));
  const wiringPath = require.resolve(paths.file('src/main/app/factory-wiring'));
  const real = require(gitOpsPath);
  const kept = [gitOpsPath, wiringPath].map((id) => [id, require.cache[id]]);
  t.after(() => {
    for (const [id, module] of kept) require.cache[id] = module;
  });
  let sleep;
  const createGitOps = (git, given) => {
    sleep = given;
    return real.createGitOps(git, given);
  };
  require.cache[gitOpsPath] = { ...require.cache[gitOpsPath], exports: { ...real, createGitOps } };
  delete require.cache[wiringPath];
  const factory = require(wiringPath).createFactory(fakeIpc().ipcMain, r.deps);
  t.after(() => factory.stop());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let done = false;
  const waiting = sleep(500).then(() => {
    done = true;
  });
  t.mock.timers.tick(499);
  await settled();
  assert.equal(done, false);
  t.mock.timers.tick(1);
  await waiting;
  assert.equal(done, true);
});
