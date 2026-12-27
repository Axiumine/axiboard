// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What actions.test.js and actions-workflows.test.js share.

const srcPaths = require('../../testing/paths');
const { beforeEach } = require('node:test');

const pr = require(srcPaths.file('pull-requests'));
const actions = require(srcPaths.file('actions'));

const DIR = '/code/widgets';
const SHA = 'c'.repeat(40);

/** gh stand-in: `answer(args, opts, n)` gives { stdout, stderr, code }. */
function setup(answer) {
  const calls = [];
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args, opts = {}) => {
      calls.push({ args, opts });
      return answer(args, opts, calls.length);
    },
  });
  return calls;
}

beforeEach(() => actions.resetCaches());

const RATE = { 'X-Ratelimit-Limit': '5000', 'X-Ratelimit-Remaining': '4990', 'X-Ratelimit-Reset': '1800000000', 'X-Ratelimit-Resource': 'core' };

/** What `gh api -i` prints: the status line, the headers (CRLF), a blank line, the body. */
function http(status, body, headers = {}) {
  const head = Object.entries({ ...RATE, ...headers })
    .map(([k, v]) => `${k}: ${v}\r\n`)
    .join('');
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const ok = status >= 200 && status < 300;
  return { code: ok ? 0 : 1, stdout: `HTTP/2.0 ${status} X\n${head}\r\n${status === 304 ? '' : text}`, stderr: ok ? '' : `gh: HTTP ${status}` };
}
const graphql = (data) => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });
const isGraphql = (args) => args[1] === 'graphql';
const path = (args) => args.find((a) => /^repos\//.test(a));

const REPO = { nameWithOwner: 'acme/widgets', url: 'https://github.com/acme/widgets', viewerPermission: 'WRITE', isArchived: false, isFork: false, defaultBranchRef: { name: 'main' } };

function apiRun(id, extra = {}) {
  return {
    id,
    run_number: id % 1000,
    run_attempt: 1,
    name: 'CI',
    display_title: 'Fix the widget',
    workflow_id: 11,
    path: '.github/workflows/ci.yml',
    event: 'push',
    status: 'completed',
    conclusion: 'success',
    head_branch: 'main',
    head_sha: SHA,
    actor: { login: 'dev-one', avatar_url: 'https://avatars.example/dev-one' },
    triggering_actor: { login: 'dev-one' },
    repository: { full_name: 'acme/widgets' },
    head_repository: { full_name: 'acme/widgets' },
    pull_requests: [],
    head_commit: { id: SHA, message: 'Fix the widget\n\nLonger text', author: { name: 'Dev One' } },
    created_at: '2026-01-01T10:00:00Z',
    run_started_at: '2026-01-01T10:00:00Z',
    updated_at: '2026-01-01T10:03:00Z',
    html_url: `https://github.com/acme/widgets/actions/runs/${id}`,
    check_suite_id: 5,
    check_suite_node_id: 'CS_kwDOABC',
    referenced_workflows: [],
    ...extra,
  };
}

function apiJob(id, name, extra = {}) {
  return {
    id,
    name,
    status: 'completed',
    conclusion: 'success',
    created_at: '2026-01-01T10:00:00Z',
    started_at: '2026-01-01T10:00:01Z',
    completed_at: '2026-01-01T10:01:00Z',
    html_url: `https://github.com/acme/widgets/actions/runs/900/job/${id}`,
    run_id: 900,
    run_attempt: 1,
    runner_name: 'GitHub Actions 7',
    runner_group_name: 'GitHub Actions',
    labels: ['ubuntu-latest'],
    workflow_name: 'CI',
    head_branch: 'main',
    head_sha: SHA,
    steps: [{ number: 1, name: 'Set up job', status: 'completed', conclusion: 'success', started_at: '2026-01-01T10:00:01Z', completed_at: '2026-01-01T10:00:02Z' }],
    ...extra,
  };
}

module.exports = { actions, DIR, SHA, setup, http, graphql, isGraphql, path, REPO, apiRun, apiJob };
