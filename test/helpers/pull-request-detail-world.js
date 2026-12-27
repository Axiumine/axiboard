// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What pull-request-detail.test.js and pull-request-detail-reads.test.js share.

const srcPaths = require('../../testing/paths');

const pr = require(srcPaths.file('pull-requests'));
const detail = require(srcPaths.file('pull-request-detail'));

const DIR = '/code/widgets';
const SHA = 'b'.repeat(40);

/** gh stand-in for pull-requests.js and its siblings: `answer(args, opts, n)` gives { stdout, stderr, code }. */
function setup(answer) {
  const calls = [];
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args, opts = {}) => {
      calls.push({ args, opts, input: opts.input ? JSON.parse(opts.input) : null });
      return answer(args, opts, calls.length);
    },
  });
  return calls;
}

const json = (data) => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });
const pullRequest = (node) => json({ repository: { pullRequest: node } });

module.exports = { pr, detail, DIR, SHA, setup, json, pullRequest };
