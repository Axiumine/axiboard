// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the main-side tests of the GitLab Issues view share: a fake glab that answers REST calls by route, in the form
// `glab api -i` prints them (status line, headers, a blank line, the body), the remotes of a folder, and builders of
// the JSON GitLab 17 gives (shaped on real answers of gitlab.com's REST API).
const srcPaths = require('./paths');

const glab = require(srcPaths.file('src/main/gitlab/glab'));
const remote = require(srcPaths.file('src/main/gitlab/remote'));
const common = require(srcPaths.file('src/main/gitlab/issues-common'));
const viewers = require(srcPaths.file('src/main/gitlab/issues-viewer'));

const DIR = '/code/widgets';
const HOSTS = JSON.stringify({ hosts: [{ host: 'gitlab.com', state: 'success', token_source: 'keyring' }] });

const headerLines = (headers) => Object.entries(headers).map(([name, value]) => `${name}: ${value}\r\n`).join('');

/** What `glab api -i` prints for a JSON body. */
const answer = (json, headers = {}, status = '200 OK') => ({
  stdout: `HTTP/2.0 ${status}\r\nContent-Type: application/json\r\n${headerLines(headers)}\r\n${JSON.stringify(json)}`, stderr: '', code: 0,
});

/** What glab prints and exits with when GitLab refuses. */
const refusal = (status, message) => ({ stdout: JSON.stringify({ message }), stderr: `glab: ${message} (HTTP ${status})\n`, code: 1 });

const GIT = (remotes) => ({ remoteList: async () => remotes, configListIncludes: async () => [] });
const ORIGIN = [{ name: 'origin', url: 'git@gitlab.com:acme/widgets.git' }, { name: 'fork', url: 'git@gitlab.com:ann/widgets.git' }];

/**
 * Sets glab and the folder's remotes up. `routes` is a list of [prefix, reply]: the first whose prefix starts the
 * request ("GET /issues?state=opened", the project's own part of the endpoint left out; the project itself is "GET /") answers,
 * a prefix ending in $ having to be the whole request; `reply` is an answer
 * or a function of the call. The calls come back as they are made.
 */
function setUp(routes = [], remotes = ORIGIN) {
  common.forgetHosts();
  viewers.forgetViewers();
  const calls = [];
  glab.init({
    runGlab: async (args, opts = {}) => {
      if (args[0] === 'auth') return { stdout: HOSTS, stderr: '', code: 0 };
      const method = args[args.indexOf('-X') + 1];
      const endpoint = args[1].replace(/^projects\/[^/]+/, '') || '/';
      const call = { method, endpoint, body: opts.input ? JSON.parse(opts.input) : null, args };
      calls.push(call);
      const line = `${method} ${endpoint}`;
      const route = routes.find(([prefix]) => (prefix.endsWith('$') ? line === prefix.slice(0, -1) : line.startsWith(prefix)));
      if (!route) return refusal(404, '404 Not Found');
      return typeof route[1] === 'function' ? route[1](call) : route[1];
    },
  });
  remote.init({ git: GIT(remotes) });
  return calls;
}

const tearDown = () => { glab.init({}); remote.init({}); common.forgetHosts(); viewers.forgetViewers(); };

const USER = (name, id) => ({ id, username: name, name: name.toUpperCase(), state: 'active', avatar_url: `https://gitlab.com/uploads/-/system/user/avatar/${id}/avatar.png`, web_url: `https://gitlab.com/${name}` });

/** An issue as GitLab's REST list gives it, with labels in details. */
const issue = (extra = {}) => ({
  id: 215412920, iid: 8, project_id: 34675721, title: 'Count installs', description: '## Problem\n\nBroken ![x](/uploads/abc/x.png)', state: 'opened',
  created_at: '2026-12-18T06:50:01.067Z', updated_at: '2026-12-18T08:38:33.556Z', closed_at: null, closed_by: null,
  labels: [{ id: 2492649, name: 'backend', description: 'Backend work', text_color: '#FFFFFF', color: '#e44d2a', archived: false }, { id: 3, name: 'type::feature', description: null, text_color: '#1F1E24', color: '#a8d695' }],
  milestone: { id: 7324679, iid: 146, group_id: 9970, title: '19.8', state: 'active', due_date: '2027-01-15' },
  assignees: [USER('bob', 20)], author: USER('ann', 10), user_notes_count: 2, merge_requests_count: 1, upvotes: 3, downvotes: 0, due_date: '2027-02-01',
  confidential: false, discussion_locked: null, issue_type: 'issue', web_url: 'https://gitlab.com/acme/widgets/-/issues/8', weight: null,
  references: { short: '#8', relative: '#8', full: 'acme/widgets#8' }, ...extra,
});

module.exports = { DIR, answer, refusal, setUp, tearDown, USER, issue, ORIGIN };
