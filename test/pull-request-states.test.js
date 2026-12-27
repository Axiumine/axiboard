// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When GitHub is asked how the pull requests of the sessions are, and what is kept of its answers (pull-request-states.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { PullRequestStates, PER_REQUEST } = require(srcPaths.file('src/main/pull-request-states'));
const { pullRequestAt } = require(srcPaths.file('src/main/session-pull-requests'));

const MINUTE = 60_000;
const NOW = 1_000_000_000_000;
const address = (number, repo = 'o/shop') => `https://github.com/${repo}/pull/${number}`;
const node = (number, more = {}) => ({ number, title: `T${number}`, url: address(number), state: 'OPEN', isDraft: false, reviewDecision: null, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] }, ...more });
const NOT_FOUND = { error: 'GitHub does not know it.', code: 'not-found' };

/** GitHub with the pull requests of `known` (by repository), or what `answers` says next. */
function world({ known = {}, answers = [] } = {}) {
  const h = { now: NOW, rows: [], known, answers, asked: [], saved: {}, linked: [], changes: 0, closedToo: [] };
  h.row = (number, { repo = 'o/shop', readAt = null, idleFor = 0 } = {}) => {
    h.rows.push({ ...pullRequestAt(address(number, repo)), readAt, activeAt: h.now - idleFor });
  };
  h.states = new PullRequestStates({
    links: {
      toRead: ({ withClosed }) => {
        h.closedToo.push(withClosed);
        return h.rows;
      },
      save: (url, reading, readAt) => {
        h.saved[url] = reading;
        for (const row of h.rows) if (row.url === url) row.readAt = readAt;
      },
      link: (...args) => h.linked.push(args),
    },
    graphql: async (target, query, { owner, repo, ...numbers }) => {
      h.asked.push([`${target.host}/${owner}/${repo}`, Object.values(numbers)]);
      assert.equal((query.match(/pullRequest\(/g) ?? []).length, Object.keys(numbers).length);
      const next = h.answers.shift();
      if (next) return next;
      const there = h.known[`${owner}/${repo}`];
      const found = Object.values(numbers).map((number) => there?.[number]);
      if (!there || found.includes(undefined)) return NOT_FOUND;
      return { ok: true, data: { repository: Object.fromEntries(found.map((one, i) => [`p${i}`, one])) } };
    },
    changed: () => {
      h.changes += 1;
    },
    now: () => h.now,
  });
  return h;
}

test('one request for each repository; what it says is kept', async () => {
  const h = world({
    known: {
      'o/shop': { 1: node(1), 2: node(2, { state: 'MERGED', title: null, commits: null }), 3: node(3, { state: 'CLOSED', isDraft: true, reviewDecision: 'APPROVED' }) },
      'o/site': { 1: null },
    },
  });
  for (const number of [1, 2, 3]) h.row(number);
  h.row(1, { repo: 'o/site' });
  await Promise.all([h.states.look(), h.states.look()]);
  assert.deepEqual(h.asked, [
    ['github.com/o/shop', [1, 2, 3]],
    ['github.com/o/site', [1]],
  ]);
  assert.deepEqual(h.saved, {
    [address(1)]: { state: 'OPEN', title: 'T1', isDraft: false, review: null, checks: 'SUCCESS' },
    [address(2)]: { state: 'MERGED', title: '', isDraft: false, review: null, checks: null },
    [address(3)]: { state: 'CLOSED', title: 'T3', isDraft: true, review: 'APPROVED', checks: 'SUCCESS' },
    [address(1, 'o/site')]: { state: 'GONE', title: '', isDraft: false, review: null, checks: null },
  });
  assert.equal(h.changes, 1);
});

test('those of a session at work today are asked about each minute, the others each quarter of an hour', async () => {
  const h = world({ known: { 'o/shop': { 1: node(1), 2: node(2), 3: node(3) } } });
  await h.states.look(); // the first look asks for all there is
  h.row(1, { readAt: NOW });
  h.row(2, { readAt: NOW, idleFor: 2 * 24 * 60 * MINUTE });
  await h.states.look();
  assert.deepEqual(h.asked, []);
  h.now += MINUTE;
  h.row(3);
  await h.states.look();
  assert.deepEqual(
    h.asked.map(([, numbers]) => numbers),
    [[1, 3]],
  );
  h.now += 14 * MINUTE;
  await h.states.look();
  assert.deepEqual(h.asked.at(-1)[1], [1, 2, 3]);
  assert.deepEqual(h.closedToo, [true, false, false, false], 'the closed ones once, as the app starts');
});

test('while GitHub does not answer, what is kept stays and the repository is asked less often', async () => {
  const down = { error: 'no network', code: 'gh-failed' };
  const h = world({ known: { 'o/shop': { 1: node(1) } }, answers: Array.from({ length: 6 }, () => down) });
  h.row(1, { readAt: NOW });
  const asks = [];
  for (let minute = 0; minute <= 240; minute++) {
    const before = h.asked.length;
    await h.states.look();
    if (h.asked.length > before) asks.push(minute);
    h.now += MINUTE;
  }
  assert.deepEqual(asks.slice(0, 7), [0, 5, 15, 35, 75, 135, 195], '5 minutes, twice as long each time, an hour at most');
  assert.deepEqual([asks[7], h.changes > 0, h.saved[address(1)].state], [196, true, 'OPEN'], 'then as before');
});

test('one that GitHub does not know hides no other; a repository it does not show is asked for once', async () => {
  const h = world({ known: { 'o/shop': { 1: node(1), 3: node(3) } } });
  for (const number of [1, 2, 3]) h.row(number);
  for (const number of [1, 2]) h.row(number, { repo: 'o/secret' });
  await h.states.look();
  assert.deepEqual(
    Object.values(h.saved).map((reading) => reading.state),
    ['OPEN', 'GONE', 'OPEN', 'GONE', 'GONE'],
  );
  assert.deepEqual(
    h.asked.filter(([name]) => name.endsWith('secret')).map(([, numbers]) => numbers),
    [[1, 2], []],
  );
});

test('a repository with many is asked for in parts', async () => {
  const numbers = Array.from({ length: PER_REQUEST + 1 }, (_, i) => i + 1);
  const h = world({ known: { 'o/shop': Object.fromEntries(numbers.map((number) => [number, node(number)])) } });
  for (const number of numbers) h.row(number);
  await h.states.look();
  assert.deepEqual(
    h.asked.map(([, some]) => some.length),
    [PER_REQUEST, 1],
  );
});

test('the user links one that GitHub knows, under the address GitHub gives it', async () => {
  const h = world({ known: { 'o/old': { 5: node(5) }, 'o/shop': { 6: node(6, { url: null }) } } });
  assert.deepEqual(await h.states.link('a', address(5, 'o/old')), { ok: true });
  assert.deepEqual(await h.states.link('a', address(6)), { ok: true });
  assert.deepEqual(
    [h.linked, h.changes],
    [
      [
        ['a', address(5)],
        ['a', address(6)],
      ],
      2,
    ],
  );
  assert.match((await h.states.link('a', 'shop 5')).error, /Paste the address/);
  assert.match((await h.states.link('a', 'https://example.com/o/shop/pull/5')).error, /Paste the address/);
  assert.deepEqual(await h.states.link('a', address(9)), { error: 'GitHub does not know it.' });
  h.answers.push({ ok: true, data: { repository: {} } });
  assert.deepEqual(await h.states.link('a', address(9)), { error: 'GitHub did not answer.' });
  assert.equal(h.linked.length, 2);
});
