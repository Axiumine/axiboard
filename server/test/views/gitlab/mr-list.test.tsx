// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of merge requests: by state, a page at a time, on OpenTUI's test renderer.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { MergeRequestRow } from '@axiboard/shared/remote/dto-gitlab';
import type { GitHubRemote } from '@axiboard/shared/remote/dto-review';
import { MrList } from '../../../src/views/gitlab/mr-list';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { repoOf } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { field, mrRow, person } from './fixtures';

const ROWS: MergeRequestRow[] = [
  mrRow({ iid: 1, title: 'Alpha', pipeline: { id: 3, status: 'success', url: null }, updatedAt: '2026-01-02T00:00:00Z' }),
  mrRow({ iid: 2, title: 'Beta', draft: true, author: person(2, 'bob') }),
  mrRow({ iid: 3, title: 'Gamma', state: 'merged' }),
  mrRow({ iid: 4, title: 'Delta', state: 'closed' }),
];

const COUNTS = { opened: 4, merged: 0, closed: 0, all: 4 };

interface Listed {
  readonly items?: MergeRequestRow[];
  readonly nextPage?: number | null;
  readonly remotes?: { name: string; slug: string }[] | undefined;
  readonly host?: string | undefined;
}

const listing = ({ items = ROWS, nextPage = null, remotes, host }: Listed = {}) => ({ ok: true, state: 'opened', page: 1, items, nextPage, total: null, counts: COUNTS, decorated: false, remotes, host, remote: 'origin' });

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
  readonly opened: number[];
  readonly news: number[];
  readonly offered: (readonly GitHubRemote[] | undefined)[];
}

async function show(t: TestContext, answer: unknown): Promise<Shown> {
  const link = createFakeLink({ 'get-gitlab-merge-requests': answer });
  const opened: number[] = [];
  const news: number[] = [];
  const offered: (readonly GitHubRemote[] | undefined)[] = [];
  const repo = repoOf({ offerRemotes: (remotes) => offered.push(remotes) });
  const screen = await renderInShell(<MrList repo={repo} focused onOpen={(iid) => opened.push(iid)} onNew={() => news.push(1)} />, createHosts(link, 'gitlab.mrs', {}), { width: 160, height: 30 });
  t.after(() => screen.destroy());
  return { screen, link, opened, news, offered };
}

const asked = (link: FakeLink): unknown[] => link.callsOf('get-gitlab-merge-requests').map((params) => params[2]);

test('each merge request shows its number, author, branches and pipeline, and Enter opens it', async (t) => {
  const { screen, opened, offered } = await show(t, listing({ remotes: [{ name: 'origin', slug: 'g/p' }], host: 'gitlab.example.com' }));
  const frame = await screen.frame();
  assert.match(frame, /4 open/);
  assert.match(frame, /!1 Alpha/);
  assert.match(frame, /pipeline passed/);
  assert.match(frame, /bob/);
  assert.deepEqual(offered.at(-1), [{ name: 'origin', slug: 'g/p', host: 'gitlab.example.com' }]);
  await screen.press('return');
  assert.deepEqual(opened, [1]);
});

test('remotes without a host are offered with an empty one, and none without remotes', async (t) => {
  const hostless = await show(t, listing({ remotes: [{ name: 'origin', slug: 'g/p' }] }));
  await hostless.screen.settle();
  assert.deepEqual(hostless.offered.at(-1), [{ name: 'origin', slug: 'g/p', host: '' }]);
  const bare = await show(t, listing());
  await bare.screen.settle();
  assert.ok(bare.offered.length > 0);
  assert.equal(bare.offered.at(-1), undefined);
});

test('the arrows change the state that is read, and r reads again', async (t) => {
  const { screen, link } = await show(t, listing());
  await screen.press('right');
  assert.deepEqual(asked(link).at(-1), { state: 'merged', page: 1 });
  await screen.press('left');
  assert.deepEqual(asked(link).at(-1), { state: 'opened', page: 1 });
  const before = asked(link).length;
  await screen.press('r');
  assert.equal(asked(link).length, before + 1);
});

test('m reads the next page as long as there is one', async (t) => {
  let second: number | null = 2;
  const { screen, link } = await show(t, (_project: unknown, _folder: unknown, params: unknown) => (field(params, 'page') === 1 ? listing({ items: ROWS.slice(0, 1), nextPage: second }) : listing({ items: ROWS.slice(1, 2) })));
  await screen.press('m');
  assert.match(await screen.frame(), /!2 Beta/);
  // The next page alone is read.
  assert.deepEqual(asked(link), [
    { state: 'opened', page: 1 },
    { state: 'opened', page: 2 },
  ]);
  await screen.press('r');
  assert.deepEqual(asked(link).slice(2), [
    { state: 'opened', page: 1 },
    { state: 'opened', page: 2 },
  ]);
  second = null;
  await screen.press('r');
  assert.deepEqual(asked(link).at(-1), { state: 'opened', page: 1 });
  assert.doesNotMatch(await screen.frame(), /!2 Beta/);
});

test('a merge request that a newer one moved to the next page is listed once, and m waits for its answer', async (t) => {
  let answer: (() => void) | undefined;
  const { screen, link } = await show(t, (_project: unknown, _folder: unknown, params: unknown) => {
    if (field(params, 'page') === 1) return listing({ items: ROWS.slice(0, 2), nextPage: 2 });
    return new Promise((resolve) => {
      answer = () => resolve(listing({ items: ROWS.slice(1, 3) }));
    });
  });
  await screen.press('m', 'm');
  assert.equal(asked(link).length, 2);
  await screen.run(() => answer?.());
  const frame = await screen.frame();
  assert.equal(frame.split('!2 Beta').length, 2);
  assert.match(frame, /!3 Gamma/);
});

test('n asks for a new merge request', async (t) => {
  const { screen, news } = await show(t, listing({ items: [] }));
  assert.match(await screen.frame(), /No merge requests\./);
  await screen.press('n');
  assert.deepEqual(news, [1]);
});

test('/ searches on GitLab, and x clears what narrows the list', async (t) => {
  const { screen, link } = await show(t, listing());
  await screen.press('/');
  await screen.type('fix');
  await screen.press('return');
  assert.deepEqual(asked(link).at(-1), { state: 'opened', page: 1, search: 'fix' });
  assert.match(await screen.frame(), /Search: “fix”/);
  await screen.press('x');
  assert.deepEqual(asked(link).at(-1), { state: 'opened', page: 1 });
  await screen.press('/', 'escape');
  assert.doesNotMatch(await screen.frame(), /Search: /);
});

test('f narrows by a filter of the project, and says which are on', async (t) => {
  const link = createFakeLink({
    'get-gitlab-merge-requests': listing(),
    'get-gitlab-merge-request-candidates': { ok: true, kind: 'users', more: false, items: [person(1, 'ann')] },
  });
  const screen = await renderInShell(<MrList repo={repoOf()} focused onOpen={() => undefined} onNew={() => undefined} />, createHosts(link, 'gitlab.mrs', {}), { width: 160, height: 40 });
  t.after(() => screen.destroy());
  await screen.press('f', 'return', 'down', 'return');
  assert.deepEqual(asked(link).at(-1), { state: 'opened', page: 1, author: 'ann' });
  assert.match(await screen.frame(), /Author: ann/);
  await screen.press('f', 'escape');
  assert.deepEqual(asked(link).at(-1), { state: 'opened', page: 1, author: 'ann' });
});

test('a failed read says what GitLab said', async (t) => {
  const { screen } = await show(t, { ok: false, code: 'forbidden', error: 'no access' });
  assert.match(await screen.frame(), /Error: Not allowed: no access/);
});
