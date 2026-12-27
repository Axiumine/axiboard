// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two sessions landing through the merge queue's tools with the real git-mq, only when asked:
//   AXIBOARD_TEST_GIT_MQ=1 node testing/run-node-tests.mjs test/merge-queue-sessions-real.test.js
// It uses the git-mq found on this computer, on a throwaway repository with a local bare remote and a HOME of its own.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { underElectron } = require('../testing/electron-db');
const { locateGitMq } = require('../src/main/merge-queue/git-mq-program');

const asked = process.env.AXIBOARD_TEST_GIT_MQ === '1';
const found = asked ? locateGitMq() : null;
let skip = false;
if (!asked) skip = 'set AXIBOARD_TEST_GIT_MQ=1 to run against the real git-mq';
else if (!found) skip = 'no git-mq on this computer';

test('two sessions send, a conflict and a broken check are solved, and each outcome is told once', { skip, timeout: 300000 }, async () => {
  await assert.doesNotReject(
    underElectron(`
    const { round } = require(${JSON.stringify(require.resolve('./helpers/merge-queue-round'))});
    await round(db, ${JSON.stringify(found)});
  `),
  );
});
