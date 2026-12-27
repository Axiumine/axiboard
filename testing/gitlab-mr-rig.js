// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the merge request tests of main share: a fake glab that answers `glab api` calls from a table of routes (as glab 1.140
// prints them with -i: status line, headers, blank line, body), a fake git with one GitLab remote, and the calls it got.
const srcPaths = require('./paths');

/** @type {typeof import('../src/main/gitlab/glab')} */
const glab = require(srcPaths.file('src/main/gitlab/glab'));
/** @type {typeof import('../src/main/gitlab/remote')} */
const remote = require(srcPaths.file('src/main/gitlab/remote'));
/** @type {typeof import('../src/main/gitlab/mr-target')} */
const target = require(srcPaths.file('src/main/gitlab/mr-target'));

const HOSTS = JSON.stringify({ hosts: [{ host: 'gitlab.com', state: 'success', token_source: 'keyring' }] });

/** An answer glab gives for a successful call. */
function ok(/** @type {unknown} */ json, /** @type {import('./glab-fakes').AnswerHeaders} */ headers = {}, status = '200 OK') {
  const lines = Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}\r\n`)
    .join('');
  const body = json === undefined ? '' : JSON.stringify(json);
  return { stdout: `HTTP/2.0 ${status}\r\nContent-Type: application/json\r\n${lines}\r\n${body}`, stderr: '', code: 0 };
}

/** An answer glab gives for a call GitLab refused. */
function refused(/** @type {number} */ status, /** @type {string} */ message) {
  return { stdout: JSON.stringify({ message }), stderr: `glab: ${message} (HTTP ${status})\n`, code: 1 };
}

/**
 * Set up the fakes. `routes` is a list of [pattern, answer]: the first whose pattern (a RegExp) matches `METHOD endpoint` answers;
 * an answer is a glab result, or a function of ({ method, endpoint, input }). A call no route takes gets a 404.
 * Returns { calls, stop }: the calls (method, endpoint, input as parsed JSON) and what puts the real ones back.
 */
function rig(/** @type {import('./glab-fakes').MrRoute[]} */ routes, { remoteUrl = 'git@gitlab.com:acme/widgets.git', hosts = HOSTS } = {}) {
  /** @type {import('./glab-fakes').MrCall[]} */
  const calls = [];
  for (const cache of Object.values(target.caches)) cache.clear();
  remote.init({ git: { remoteList: async () => [{ name: 'origin', url: remoteUrl }], configListIncludes: async () => [] } });
  glab.init({
    runGlab: async (args, opts = {}) => {
      if (args[0] === 'auth') return { stdout: hosts, stderr: '', code: 0 };
      const graphql = args[1] === 'graphql';
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- fixed patterns of the test rig
      const method = graphql ? 'POST' : args[args.indexOf('-X') + 1];
      /** @type {unknown} */
      const input = opts.input ? JSON.parse(opts.input) : null;
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- fixed patterns of the test rig
      const endpoint = args[1];
      calls.push({ method, endpoint, input, args });
      const route = routes.find(([pattern]) => pattern.test(`${method} ${endpoint}`));
      if (!route) return refused(404, '404 Not Found');
      return typeof route[1] === 'function' ? route[1]({ method, endpoint, input }) : route[1];
    },
  });
  return {
    calls,
    stop() {
      glab.init({});
      remote.init({});
      for (const cache of Object.values(target.caches)) cache.clear();
    },
  };
}

module.exports = { rig, ok, refused, HOSTS };
