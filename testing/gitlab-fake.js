// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A fake GitLab for the tests of the Pipelines modules: a stand-in for glab that answers REST calls from a function,
// the way glab 1.140 does with `-i` (the status line, the headers, a blank line, the body), and a folder whose only
// remote is acme/widgets on gitlab.com. The calls it got are returned as they come.
'use strict';
const { mock } = require('node:test');
const srcPaths = require('./paths');

/** @type {typeof import('../src/main/gitlab/glab')} */
const glab = require(srcPaths.file('src/main/gitlab/glab'));
/** @type {typeof import('../src/main/gitlab/remote')} */
const remote = require(srcPaths.file('src/main/gitlab/remote'));

const PROJECT = 'projects/acme%2Fwidgets';
// What the modules keep for a while (the hosts glab knows, the pipelines read) goes stale as the clock says; a test starts from none.
const STALE_MS = 7 * 60 * 60 * 1000;
let clock = false;

/** Make what the modules kept stale, by the clock of the test (Date is the test's own from here). */
function expireKept() {
  if (!clock) {
    mock.timers.enable({ apis: ['Date'], now: Date.now() });
    clock = true;
  }
  mock.timers.tick(STALE_MS);
}
const SIGNED_IN = { stdout: JSON.stringify({ hosts: [{ host: 'gitlab.com', state: 'success', token_source: 'keyring' }] }), stderr: '', code: 0 };

/** A REST answer with a JSON body and the headers given. */
function json(/** @type {unknown} */ body, /** @type {import('./glab-fakes').AnswerHeaders} */ headers = {}, status = '200 OK') {
  const lines = Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}\r\n`)
    .join('');
  return { stdout: `HTTP/2.0 ${status}\r\nContent-Type: application/json\r\n${lines}\r\n${JSON.stringify(body)}`, stderr: '', code: 0 };
}

/** A failure the way glab 1.140 words it: the server's body on stdout, the message on stderr. */
function failure(/** @type {number} */ status, /** @type {string} */ message) {
  return { stdout: JSON.stringify({ message }), stderr: `glab: ${message} (HTTP ${status})\n`, code: 1 };
}

/**
 * Sets up a fake glab. `answer(path, method, body, call)` gets the endpoint below the project (`/pipelines?per_page=25`,
 * or the whole endpoint when it is not the project's), the method and the JSON body, and gives a result (json(...),
 * failure(...), or a bare glab result); with nothing it answers 404. `remotes` are the folder's git remotes.
 */
function install(/** @type {import('./glab-fakes').PipelineAnswer} */ answer, { remotes = [{ name: 'origin', url: 'git@gitlab.com:acme/widgets.git' }], hosts = SIGNED_IN } = {}) {
  /** @type {import('./glab-fakes').PipelineCall[]} */
  const calls = [];
  glab.init({
    runGlab: async (args, opts = {}) => {
      const call = { args, input: opts.input ?? null, binary: opts.binary ?? false, timeoutMs: opts.timeoutMs, env: opts.env ?? {} };
      calls.push(call);
      if (args[0] === 'auth') return hosts;
      const endpoint = args[1].startsWith(PROJECT) ? args[1].slice(PROJECT.length) : args[1];
      const method = args.includes('-X') ? args[args.indexOf('-X') + 1] : 'GET';
      /** @type {unknown} */
      const body = opts.input ? JSON.parse(opts.input) : undefined;
      const reply = await answer(endpoint, method, body, call);
      return reply ?? failure(404, '404 Not Found');
    },
  });
  remote.init({ git: { remoteList: async () => remotes, configListIncludes: async () => [] } });
  expireKept();
  return calls;
}

/** Puts the real glab and git back. */
function uninstall() {
  glab.init({});
  remote.init({});
  mock.timers.reset();
  clock = false;
}

module.exports = { install, uninstall, json, failure, SIGNED_IN, PROJECT };
