// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's limit of requests, which stops every read of the Overview from the host that is out of them, and no other
// (src/main/overview/github-limit.ts); and what a failure of gh or glab is called on a card (forge-failures.ts).
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const pr = require(paths.file('pull-requests'));
const { createGitHubLimit, gitHubHostOf, gitHubResetOf } = require(paths.file('src/main/overview/github-limit'));
const { missingProgram, plainFailure } = require(paths.file('src/main/overview/forge-failures'));
const { SourceError } = require(paths.file('src/main/overview/reading'));

afterEach(() => {
  pr.init({});
});

const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 16, 12, 0, 30);
const LIMIT = () => new SourceError('GraphQL: API rate limit exceeded for user ID 1.');

/** A guard with a clock of its own; the folder of a project says its host. */
function rig({ resetOf = async () => null, hostOf = async (_project, folder) => (folder === '/w/work' ? 'github.example.com' : 'github.com') } = {}) {
  const clock = { now: NOW };
  const warned = [];
  const hosts = [];
  const resets = [];
  const limit = createGitHubLimit({
    now: () => clock.now,
    warn: (message) => {
      warned.push(message);
    },
    hostOf: (...args) => {
      hosts.push(args);
      return hostOf(...args);
    },
    resetOf: (host) => {
      resets.push(host);
      return resetOf(host);
    },
  });
  let made = 0;
  const ask = (channel, folder, { fails = null, opts } = {}) =>
    limit.guard(channel, ['p1', folder, opts], async () => {
      made += 1;
      if (fails) throw fails;
      return 'answer';
    });
  return { ask, limit, clock, warned, hosts, resets, made: () => made };
}

test('after one read hits the limit every read of that host waits until GitHub answers again, and says until when', async () => {
  const { ask, clock, hosts, made, resets } = rig({ resetOf: async () => NOW + 10 * MINUTE });
  assert.equal(await ask('get-issues', '/w/app'), 'answer');
  assert.deepEqual(hosts, [], 'nobody asks for the host while nothing waits');
  const message = 'GitHub can be read again from 12:11: its limit of requests is used up.';
  const until = Date.UTC(2026, 11, 16, 12, 11);
  await assert.rejects(ask('get-pull-requests', '/w/app', { fails: LIMIT() }), { message, code: 'rate-limited', resetAt: until });
  for (const channel of ['get-pull-requests', 'get-pull-request', 'get-issues', 'get-issues-mine', 'get-actions-runs', 'get-overlapping-pulls-all', 'get-pull-requests-mine']) {
    await assert.rejects(ask(channel, '/w/app'), { message, resetAt: until }, channel);
  }
  assert.equal(made(), 2, 'none of them was made');
  assert.deepEqual(resets, ['github.com']);
  clock.now = until - 1;
  await assert.rejects(ask('get-issues', '/w/app'));
  clock.now = until;
  assert.equal(await ask('get-issues', '/w/app'), 'answer');
});

test('another host has a limit of its own, and GitLab is never stopped', async () => {
  const { ask, warned, hosts } = rig();
  await assert.rejects(ask('get-issues', '/w/app', { fails: LIMIT(), opts: { remote: 'upstream' } }));
  assert.deepEqual(hosts, [['p1', '/w/app', 'upstream']], 'the host is that of the remote that was asked');
  assert.equal(await ask('get-issues', '/w/work'), 'answer');
  assert.equal(await ask('get-gitlab-issues', '/w/app'), 'answer');
  assert.equal(await ask('get-overlapping-pulls', '/w/app', { opts: { forge: 'gitlab' } }), 'answer');
  const refused = new SourceError('GitLab: HTTP 429');
  await assert.rejects(ask('get-gitlab-issues', '/w/app', { fails: refused }), refused);
  assert.equal(await ask('get-gitlab-issues', '/w/app'), 'answer');
  assert.deepEqual(warned, []);
});

test('several reads that hit the limit together wait for one question of when it ends', async () => {
  let tell;
  const { ask, resets } = rig({
    resetOf: () =>
      new Promise((resolve) => {
        tell = resolve;
      }),
  });
  const together = [ask('get-issues', '/w/app', { fails: LIMIT() }), ask('get-pull-requests', '/w/app', { fails: new SourceError('gh: HTTP 429') })];
  const settled = Promise.allSettled(together);
  while (!tell) await Promise.resolve();
  const later = Promise.allSettled([ask('get-actions-runs', '/w/app')]);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  tell(NOW + 5 * MINUTE);
  const all = [...(await settled), ...(await later)];
  assert.equal(new Set(all.map(({ reason }) => reason.resetAt)).size, 1);
  assert.equal(resets.length, 1);
});

test('the wait is what the failure says, else what GitHub says, a quarter of an hour when nobody does, and from a minute to an hour', async () => {
  const until = async (given, fails = LIMIT()) => {
    const { ask, resets } = rig(given);
    const [{ reason }] = await Promise.allSettled([ask('get-issues', '/w/app', { fails })]);
    return [(reason.resetAt - NOW) / MINUTE, resets.length];
  };
  const coded = new SourceError('The limit is used up', { code: 'rate-limited', resetAt: NOW + 20 * MINUTE });
  assert.deepEqual(await until({}, coded), [20.5, 0], 'to the full minute');
  assert.deepEqual(await until({ resetOf: async () => NOW + 30 * MINUTE }), [30.5, 1]);
  assert.deepEqual(await until({}), [15.5, 1]);
  assert.deepEqual(
    await until({
      resetOf: async () => {
        throw new Error('offline');
      },
    }),
    [15.5, 1],
  );
  assert.deepEqual(await until({ resetOf: async () => NOW - 5 * MINUTE }), [1.5, 1]);
  assert.deepEqual(await until({ resetOf: async () => NOW + 600 * MINUTE }), [60.5, 1]);
});

test('a clock that was set back does not make GitHub wait for hours', async () => {
  const { ask, clock } = rig();
  await assert.rejects(ask('get-issues', '/w/app', { fails: LIMIT() }));
  clock.now -= 5 * 60 * MINUTE;
  assert.equal(await ask('get-issues', '/w/app'), 'answer');
});

test('any other failure goes through, a folder whose host cannot be told counts for github.com, and a channel nobody listed is told once', async () => {
  const { ask, limit, hosts, warned } = rig({
    hostOf: async () => {
      throw new Error('no git');
    },
  });
  for (const other of [new SourceError('gh: HTTP 502'), new Error('API rate limit exceeded')]) await assert.rejects(ask('get-issues', '/w/app', { fails: other }), other);
  assert.equal(await ask('get-issues', '/w/app'), 'answer');
  await assert.rejects(ask('get-issues', undefined, { fails: LIMIT() }), { code: 'rate-limited' });
  await assert.rejects(ask('get-issues', '/w/work'), { code: 'rate-limited' });
  await assert.rejects(
    limit.guard('get-issues', [], async () => 'answer'),
    { code: 'rate-limited' },
  );
  assert.deepEqual(hosts.at(-1), ['', '', null]);
  const mine = LIMIT();
  await assert.rejects(ask('get-something-new', '/w/app', { fails: mine }), mine);
  await assert.rejects(ask('get-something-new', '/w/app', { fails: mine }), mine);
  await assert.rejects(ask('get-something-new', '/w/app', { fails: new Error('no') }), /no/);
  assert.equal(warned.length, 1);
  assert.match(warned[0], /get-something-new/);
});

test('the host of a folder is that of its remote, and github.com for one without any', async () => {
  const remotes = [
    { name: 'origin', url: 'git@github.example.com:acme/app.git' },
    { name: 'fork', url: 'git@github.com:me/app.git' },
  ];
  pr.init({ git: { remoteList: async (folder) => (folder === '/w/none' ? [] : remotes), configListIncludes: async () => [] } });
  assert.deepEqual(await Promise.all([gitHubHostOf('/w/app', null), gitHubHostOf('/w/app', 'fork'), gitHubHostOf('/w/none', null)]), ['github.example.com', 'github.com', 'github.com']);
});

test('when a host answers again is the latest of its limits that are used up, asked of gh without costing a request', async () => {
  const calls = [];
  const resources = { core: { remaining: 0, reset: 1000 }, graphql: { remaining: 0, reset: 2000 }, search: { remaining: 5, reset: 9000 }, odd: null };
  let answer = { code: 0, stdout: JSON.stringify({ resources }), stderr: '' };
  pr.init({
    runGh: async (args) => {
      calls.push(args);
      return answer;
    },
  });
  assert.equal(await gitHubResetOf('github.example.com'), 2_000_000);
  assert.ok(calls[0].includes('rate_limit') && calls[0].includes('github.example.com'), calls[0].join(' '));
  answer = { code: 0, stdout: JSON.stringify({ resources: { core: { remaining: 3, reset: 1000 } } }), stderr: '' };
  assert.equal(await gitHubResetOf('github.com'), null, 'GitHub has a second limit, which it does not tell of');
  answer = { code: 1, stdout: '', stderr: 'offline' };
  assert.equal(await gitHubResetOf('github.com'), null);
});

test('what gh and glab say of the network and of a slow server is told in plain words, and the rest as it is', () => {
  const plain = (words, more, service = 'github') => plainFailure(service, new SourceError(words, more));
  for (const words of ['error connecting to api.github.com', 'dial tcp: lookup gitlab.com: no such host', 'read: connection reset by peer', 'net/http: TLS handshake timeout', 'network is unreachable']) {
    assert.deepEqual([plain(words, { code: 'gh-failed' }).message, plain(words).code], ['GitHub cannot be reached: is this computer online?', 'network'], words);
  }
  assert.equal(plain('odd', { code: 'network' }, 'gitlab').message, 'GitLab cannot be reached: is this computer online?');
  assert.deepEqual([plain('glab did not answer within 30 seconds', { code: 'glab-failed' }, 'gitlab').message, plain('timed out', { code: 'glab-failed' }).code], ['GitLab took too long to answer.', 'glab-failed']);
  const same = [new SourceError('It did not answer within 45 seconds.'), new SourceError('dial tcp', { resetAt: 5 }), new Error('dial tcp'), new SourceError('HTTP 502', { code: 'gh-failed' })];
  for (const one of same) assert.equal(plainFailure('github', one), one);
  assert.deepEqual([missingProgram('github', 'gh-missing'), missingProgram('gitlab', 'glab-missing'), missingProgram('gitlab', 'glab-auth')], ['The GitHub CLI (gh) is not installed on this computer.', 'The GitLab CLI (glab) is not installed on this computer.', null]);
});
