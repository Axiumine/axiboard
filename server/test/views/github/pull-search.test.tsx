// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list's search, its People filter, the prompt, and several repositories in one list.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Search } from '@axiboard/shared/pulls-search-model';
import { promptMenu } from '../../../src/views/github/pull-menus';
import { PullList } from '../../../src/views/github/pulls-list';
import type { FakeLinkOptions } from '../../support/fake-link';
import { harness, repoOf, REF, scriptedDialogs, type Harnessed, type Said } from '../../support/forges';
import type { Rendered } from '../../support/render-view';
import { aPull, aRepo, mount } from './pull-fixtures';

const DONE = '\u0000done';

const OPEN = {
  ok: true,
  repo: aRepo(),
  items: [aPull({ number: 1, title: 'Alpha', author: 'ann', viewerDidAuthor: true, updatedAt: '2026-01-02T00:00:00Z' }), aPull({ number: 2, title: 'Beta', author: 'bob' })],
};

const TEXTS = {
  ok: true,
  items: [
    { number: 1, updatedAt: '2026-01-02T00:00:00Z', body: 'mentions needle', comments: ['needle too'], files: ['db/needle.sql'] },
    { number: 2, body: '', comments: [], files: ['readme.md'] },
  ],
};

interface Shown {
  readonly screen: Rendered;
  readonly h: Harnessed;
  readonly opened: { number: number; search: Search }[];
}

async function show(t: TestContext, texts: unknown, said: readonly Said[] = [], options: FakeLinkOptions = {}): Promise<Shown> {
  const h = harness({ 'get-pull-requests': OPEN }, said, { computer: { 'get-pull-request-texts': texts }, ...options });
  const opened: { number: number; search: Search }[] = [];
  const screen = await mount(t, <PullList repo={repoOf()} focused onOpen={(pr, _ref, search) => opened.push({ number: pr.number, search })} onNew={() => undefined} />, h);
  return { screen, h, opened };
}

test('/ searches descriptions, comments and files, says where, and escape ends it', async (t) => {
  const { screen, h, opened } = await show(t, TEXTS);
  await screen.press('/');
  await screen.type('needle');
  await screen.press('return');
  const frame = await screen.frame();
  assert.match(frame, /found in description, 1 comment and 1 file/);
  assert.match(frame, /1 of 2 pull requests match/);
  assert.doesNotMatch(frame, /Beta/);
  assert.deepEqual(h.link.callsOf('get-pull-request-texts')[0]?.[2], { numbers: [2, 1] });
  await screen.press('return');
  assert.equal(opened[0]?.number, 1);
  assert.equal(opened[0].search.raw, 'needle');
  await screen.press('escape');
  assert.match(await screen.frame(), /Beta/);
  await screen.press('/');
  await screen.type('nothing at all');
  await screen.press('return');
  assert.match(await screen.frame(), /No open or draft pull requests matching “nothing at all”/);
  // Escape ends it from the line too.
  await screen.press('/', 'escape');
  assert.match(await screen.frame(), /Beta/);
  assert.doesNotMatch(await screen.frame(), /Search /);
});

test('what cannot be searched is said, and t tries again', async (t) => {
  const answers: unknown[] = [{ error: 'gh said no' }, { ok: true, items: [] }, {}];
  const { screen, h } = await show(t, () => answers.shift() ?? TEXTS);
  await screen.press('/');
  await screen.type('needle');
  await screen.press('return');
  assert.match(await screen.frame(), /2 pull requests could not be searched: gh said no/);
  await screen.press('t');
  assert.match(await screen.frame(), /GitHub did not give them\./);
  await screen.press('t');
  assert.match(await screen.frame(), /GitHub could not be read\./);
  h.link.answer('get-pull-request-texts', () => {
    throw new Error('engine gone');
  });
  await screen.press('t');
  assert.match(await screen.frame(), /engine gone/);
});

test('a people filts by author, and y copies a prompt about those shown', async (t) => {
  const { screen, h } = await show(t, TEXTS, ['bob', DONE, null, '0']);
  await screen.press('a');
  assert.deepEqual(h.asked[0]?.titles, ['Done', '[ ] ann (you)', '[ ] bob']);
  const frame = await screen.frame();
  assert.match(frame, /People: bob/);
  assert.doesNotMatch(frame, /Alpha/);
  await screen.press('a');
  assert.match(await screen.frame(), /People: bob/);
  await screen.press('y');
  assert.equal(h.asked.at(-1)?.title, '1 pull request shown');
});

test('a prompt says what it copied, and nothing when the terminal cannot copy', async () => {
  const pr = aPull({ number: 3 });
  const shown = [
    { folder: 'a', repo: aRepo(), pr },
    { folder: 'a', repo: aRepo(), pr: aPull({ number: 4 }) },
  ];
  for (const copied of [true, false]) {
    const scripted = scriptedDialogs(['1']);
    const texts: string[] = [];
    await promptMenu(
      {
        dialogs: scripted.dialogs,
        copy: (text) => {
          texts.push(text);
          return copied;
        },
      },
      shown,
    );
    assert.match(texts[0] ?? '', /- #3 Add a thing\n- #4 Add a thing/);
    assert.deepEqual(
      scripted.notices.map((one) => one.text),
      copied ? ['Copied a prompt with the numbers and titles of 2 pull requests.'] : [],
    );
  }
  const none = scriptedDialogs([null]);
  await promptMenu({ dialogs: none.dialogs, copy: () => true }, []);
  assert.equal(none.asked[0]?.title, 'No pull requests shown');
  assert.deepEqual(none.asked[0].titles, []);
});

test('several repositories are one list, each row with the name of its own', async (t) => {
  const beta = { ...REF, folder: '/work/beta' };
  const h = harness(
    {
      'get-pull-requests': (_project: unknown, folder: unknown) => (folder === '/work/beta' ? { ok: false, error: 'no access' } : OPEN),
    },
    [null],
  );
  const opened: string[] = [];
  const repo = repoOf({ folders: ['/work/repo', beta.folder], shown: ['/work/repo', beta.folder] });
  const screen = await mount(t, <PullList repo={repo} focused onOpen={(pr, ref) => opened.push(`${ref.folder}#${pr.number}`)} onNew={() => undefined} />, h);
  const frame = await screen.frame();
  assert.match(frame, /repo #1 Alpha/);
  assert.match(frame, /Error: beta: no access/);
  await screen.press('return');
  assert.deepEqual(opened, ['/work/repo#2']);
  await screen.press('.');
  assert.equal(h.asked[0]?.title, 'Pull request #2');
  await screen.press('n');
  assert.equal(h.notices.at(-1)?.text, 'The new pull request is of repo.');
});

test('a row of another repository is opened on the remote its list was read from, where it named one', async (t) => {
  for (const remote of ['up', undefined]) {
    // Newer than those of the first repository: its row is the first.
    const newest = { ...OPEN, ...(remote ? { remote } : {}), items: [aPull({ number: 8, createdAt: '2031-01-01T00:00:00Z' })] };
    const h = harness({ 'get-pull-requests': (_project: unknown, folder: unknown) => (folder === '/work/beta' ? newest : OPEN) });
    const opened: unknown[] = [];
    const repo = repoOf({ folders: ['/work/repo', '/work/beta'], shown: ['/work/repo', '/work/beta'] });
    const screen = await mount(t, <PullList repo={repo} focused onOpen={(_pr, ref) => opened.push([ref.folder, ref.remote])} onNew={() => undefined} />, h);
    await screen.press('return');
    assert.deepEqual(opened, [['/work/beta', remote]]);
  }
});

test('the texts are asked on the remote the list was read from', async (t) => {
  const h = harness({ 'get-pull-requests': OPEN }, [], { computer: { 'get-pull-request-texts': TEXTS } });
  const repo = repoOf({ ref: { ...REF, remote: 'up' } });
  const screen = await mount(t, <PullList repo={repo} focused onOpen={() => undefined} onNew={() => undefined} />, h);
  await screen.press('/');
  await screen.type('needle');
  await screen.press('return');
  assert.deepEqual(h.link.callsOf('get-pull-request-texts')[0]?.[2], { numbers: [2, 1], remote: 'up' });
});
