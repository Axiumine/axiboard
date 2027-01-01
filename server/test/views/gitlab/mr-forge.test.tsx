// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters of the merge requests, what stands over a request's page, its differences and the pages they lead to.
import type { MergeRequestHead, MrFile } from '@axiboard/shared/remote/dto-gitlab';
import { emptyFilters, type Filters } from '@axiboard/shared/gitlab-mr-filters';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/gitlab/index';
import { chooseFilter } from '../../../src/views/gitlab/mr-filters';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { forgesAnswer, harness, type Said } from '../../support/forges';
import { madeUpNetwork } from '../../support/picture-network';
import { renderView, type Rendered } from '../../support/render-view';
import { answer } from '../screen';
import { field, mrHead, mrRow, note, person, thread } from './fixtures';

const view = VIEWS.find((one) => one.id === 'gitlab.mrs');

const ITEMS: Record<string, unknown[]> = { users: [person(1, 'ann')], milestones: [{ id: 3, title: 'v1' }], branches: [{ name: 'main', default: true }], labels: [{ name: 'bug' }] };

const candidates = (_project: unknown, _folder: unknown, params: unknown): unknown => ({ ok: true, more: false, kind: field(params, 'kind'), items: ITEMS[String(field(params, 'kind'))] });

const chosen = async (filters: Filters, said: readonly Said[]) => {
  const h = harness({ 'get-gitlab-merge-request-candidates': candidates }, said);
  return chooseFilter({ ...h }, filters);
};

test('each filter menu changes its own filter, and clear takes them all off', async () => {
  const none = emptyFilters();
  assert.equal((await chosen(none, ['author', 'ann']))?.author, 'ann');
  assert.equal((await chosen(none, ['assignee', 'None']))?.assignee, 'None');
  assert.equal((await chosen(none, ['reviewer', 'ann']))?.reviewer, 'ann');
  assert.equal((await chosen(none, ['milestone', 'v1']))?.milestone, 'v1');
  assert.equal((await chosen(none, ['target', 'main']))?.target, 'main');
  assert.equal((await chosen(none, ['sort', 'created-asc']))?.sort, 'created-asc');
  assert.equal((await chosen(none, ['draft', 'yes']))?.draft, 'yes');
  assert.equal((await chosen(none, ['draft', 'no']))?.draft, 'no');
  assert.equal((await chosen({ ...none, draft: 'yes' }, ['draft', '']))?.draft, '');
  assert.deepEqual((await chosen(none, ['labels', 'bug', '\u0000done']))?.labels, ['bug']);
  assert.equal(await chosen(none, ['labels', null]), null);
  assert.equal(await chosen(none, ['author', null]), null);
  assert.equal(await chosen(none, [null]), null);
  assert.deepEqual(await chosen({ ...none, author: 'ann' }, ['clear']), none);
});

test('labels GitLab has more of are asked by name, and leaving that changes nothing', async () => {
  const more = (_project: unknown, _folder: unknown, params: unknown): unknown => ({ ok: true, more: true, kind: field(params, 'kind'), items: ITEMS['labels'] });
  const h = harness({ 'get-gitlab-merge-request-candidates': more }, ['labels', null]);
  assert.equal(await chooseFilter({ ...h }, emptyFilters()), null);
  assert.equal(h.asked[1]?.title, 'Labels');
});

test('a filter whose choices cannot be read says why', async () => {
  const h = harness({ 'get-gitlab-merge-request-candidates': { ok: false, code: 'forbidden', error: 'no' } }, ['author']);
  assert.equal(await chooseFilter({ ...h }, emptyFilters()), null);
  assert.deepEqual(h.notices, [{ text: 'Not allowed: no', kind: 'error' }]);
});

const file = (over: Partial<MrFile> & Pick<MrFile, 'path'>): MrFile => ({ oldPath: '', status: 'modified', diff: '@@ -1 +1 @@\n-before\n+after\n', insertions: 1, deletions: 1, tooLarge: false, collapsed: false, ...over });

const overview = (head: MergeRequestHead) => ({ ok: true, part: 'overview', host: 'gitlab.example.com', fullPath: 'g/p', head, timeline: { items: [], truncated: false, error: null }, approvals: null, me: null });

function linkFor(head: MergeRequestHead, found: unknown = null): FakeLink {
  const parts: Record<string, unknown> = {
    overview: overview(head),
    changes: { ok: true, part: 'changes', truncated: false, files: [file({ path: 'one.ts' }), file({ path: 'two.ts', diff: '', tooLarge: true })] },
    commits: {
      ok: true,
      part: 'commits',
      truncated: false,
      commits: [
        { sha: 'aaa', shortId: 'aaa', title: 'First', message: '', authorName: 'Ann', authoredAt: null, url: 'https://gitlab.example.com/c/aaa' },
        { sha: 'bbb', shortId: 'bbb', title: 'Second', message: '', authorName: 'Ann', authoredAt: null, url: null },
      ],
    },
  };
  return createFakeLink(
    {
      'get-project-forges': forgesAnswer([{ path: '/work/repo', gitlab: true }]),
      'get-gitlab-merge-requests': { ok: true, items: [mrRow()], page: 1, nextPage: null, counts: { opened: 1, merged: 0, closed: 0, all: 1 } },
      'get-gitlab-merge-request': (_project: unknown, _folder: unknown, params: unknown) => parts[String(field(params, 'part'))],
      'get-pull-conflicts': { ok: true, files: [], more: 0, commits: { base: 'a', head: 'b' } },
      'get-gitlab-merge-request-candidates': { ok: true, kind: 'templates', items: [], ref: 'main' },
    },
    { computer: { 'get-overlapping-pulls': found } },
  );
}

async function show(t: TestContext, link: FakeLink, target: ViewTarget = { projectId: 'p1', focusOn: { iid: '7' } }): Promise<Rendered> {
  assert.ok(view);
  const screen = await renderView(view, target, link, { width: 160, height: 45 });
  t.after(() => screen.destroy());
  return screen;
}

test('conflicts and overlapping requests stand over the page, with their pages', async (t) => {
  const link = linkFor(mrHead({ hasConflicts: true }), { ok: true, incomplete: false, items: [{ number: 9, title: 'Other work', url: '', files: ['a.ts'] }] });
  const screen = await show(t, link);
  const frame = await screen.frame();
  assert.match(frame, /This branch has conflicts with main · x shows them/);
  assert.match(frame, /1 open merge request changes the same files · w shows them/);
  await screen.press('x');
  assert.match(await screen.frame(), /Conflicts of !7/);
  await screen.press('escape', '.');
  await screen.run(() => {
    const [asked] = screen.hosts.dialogs.asked.get();
    assert.ok(asked?.kind === 'pick');
    assert.deepEqual(
      asked.choices.map((one) => one.title).filter((title) => title.includes('onflicts') || title.includes('agent') || title.includes('same files')),
      ['Show conflicts', 'Resolve with an agent', 'Merge requests changing the same files'],
    );
    asked.answer(asked.choices.find((one) => one.title === 'Resolve with an agent')?.id ?? null);
  });
  assert.equal(screen.place().viewId, 'sessions.new');
  assert.equal(screen.place().target.focusOn?.['planText'], 'g/p!7');
  await screen.press('w');
  assert.match(await screen.frame(), /!9 Other work/);
  await screen.press('return');
  assert.deepEqual(link.callsOf('get-gitlab-merge-request').at(-1)?.[2], { iid: 9, part: 'overview' });
});

test('how it ended is said, and commits give their hash and address', async (t) => {
  const screen = await show(t, linkFor(mrHead({ state: 'merged', mergedBy: person(2, 'bob') })));
  assert.match(await screen.frame(), /Merged by bob\./);
  await screen.press('right', 'y', 'shift+y', 'down', 'shift+y');
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'GitLab gave no web address.');
});

test('f goes round the files, and a shows every difference, in one text too', async (t) => {
  const screen = await show(t, linkFor(mrHead()));
  await screen.press('right', 'right', 'return');
  assert.match(await screen.frame(), /after/);
  await screen.press('f');
  assert.match(await screen.frame(), /This diff is too large to show/);
  await screen.press('escape', 'a');
  assert.match(await screen.frame(), /▾ one\.ts/);
  await screen.press('a');
  assert.match(await screen.frame(), /two\.ts/);
});

test('the new form is asked for by the Overview, and a merge request that is made opens', async (t) => {
  const link = linkFor(mrHead());
  const screen = await show(t, link, { projectId: 'p1', focusOn: { new: '1' } });
  assert.match(await screen.frame(), /New merge request/);
  await screen.press('escape', 'n');
  assert.match(await screen.frame(), /New merge request/);
  link.answer('get-gitlab-merge-request-candidates', (_project: unknown, _folder: unknown, params: unknown) => ({
    ok: true,
    more: false,
    kind: field(params, 'kind'),
    items: [
      { name: 'main', default: false },
      { name: 'dev', default: false },
    ],
  }));
  link.answer('edit-gitlab-merge-request', { ok: true, kind: 'create', message: '', result: { iid: 7 } });
  await screen.press('home', 'return');
  await answer(screen, '');
  await answer(screen, 'dev');
  await screen.press('home', 'down', 'return');
  await answer(screen, '');
  await answer(screen, 'main');
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /!7 Add the thing/);
});

test('a branch named by the History starts the form, on its remote, and only once', async (t) => {
  const link = linkFor(mrHead());
  const target = { projectId: 'p1', focusOn: { new: '1', head: 'feat/add-widgets', base: 'dev', remote: 'upstream' } };
  const screen = await show(t, link, target);
  const frame = await screen.frame();
  assert.match(frame, /New merge request/);
  assert.match(frame, /From\s+feat\/add-widgets/);
  assert.match(frame, /Into\s+dev/);
  assert.match(frame, /Title\s+Add widgets/);
  assert.deepEqual(link.callsOf('get-gitlab-merge-request-candidates')[0]?.[2], { remote: 'upstream', kind: 'templates' });
  // The same target drawn again, as by Back: the list, and no form.
  const again = await show(t, link, target);
  assert.doesNotMatch(await again.frame(), /New merge request/);
});

test('a form left while its merge request is made replaces nothing', async (t) => {
  const release: ((answer: unknown) => void)[] = [];
  const link = linkFor(mrHead());
  link.answer('get-gitlab-merge-request-candidates', (_project: unknown, _folder: unknown, params: unknown) => ({
    ok: true,
    more: false,
    kind: field(params, 'kind'),
    items: [
      { name: 'main', default: false },
      { name: 'dev', default: false },
    ],
  }));
  link.answer('edit-gitlab-merge-request', () => new Promise((done) => release.push(done)));
  const screen = await show(t, link, { projectId: 'p1', focusOn: { new: '1' } });
  await screen.press('home', 'return');
  await answer(screen, '');
  await answer(screen, 'dev');
  await screen.press('home', 'down', 'return');
  await answer(screen, '');
  await answer(screen, 'main');
  await screen.press('ctrl+s', 'escape');
  assert.match(await screen.frame(), /1 open/);
  await screen.run(() => release[0]?.({ ok: true, kind: 'create', message: '', result: { iid: 7 } }));
  assert.match(await screen.frame(), /1 open/);
  assert.equal(link.callsOf('get-gitlab-merge-request').length, 0);
});

const LINKS = { links: [{ file: 'gitlab-mrs', itemText: 'g/p!7', sessionId: 's1', kind: 'started', at: '2030-01-01T00:00:00Z' }] };

/** The list and the page of a merge request whose project is named, with a session that worked on it. */
function linked(head: MergeRequestHead, items: unknown[] = []): FakeLink {
  const link = linkFor(head);
  const project = { host: 'gitlab.example.com', fullPath: 'g/p' };
  link.answer('get-gitlab-merge-requests', { ok: true, ...project, items: [mrRow({ labels: [{ name: 'bug', color: '#ff0000', description: '' }] })], page: 1, nextPage: null, counts: { opened: 1, merged: 0, closed: 0, all: 1 } });
  link.answer('get-gitlab-merge-request', { ...overview(head), ...project, timeline: { items, truncated: false, error: null } });
  link.answer('get-project-plan', LINKS);
  link.answer('get-projects', [{ projectPath: '/work/repo', sessions: [{ sessionId: 's1', name: 'Did it', projectPath: '/work/repo', modified: null }] }]);
  link.answer('get-session-states', []);
  return link;
}

test('a row has its labels and its sessions, s starts one and v opens the one that worked on it', async (t) => {
  const screen = await show(t, linked(mrHead()), { projectId: 'p1' });
  const frame = await screen.frame();
  assert.match(frame, /● bug/);
  assert.match(frame, /1 session/);
  await screen.press('s');
  await screen.run(() => {
    // Where two agents can be tried, the form is chosen first.
    const [asked] = screen.hosts.dialogs.asked.get();
    if (asked?.kind === 'pick') asked.answer('session');
  });
  assert.equal(screen.place().viewId, 'sessions.new');
  assert.equal(screen.place().target.focusOn?.['planFile'], 'gitlab-mrs');
  assert.equal(screen.place().target.focusOn?.['planText'], 'g/p!7');
  await screen.press('v');
  assert.equal(screen.place().viewId, 'sessions.chat');
});

test('the page says its sessions and its labels, and i shows the pictures of what is written', async (t) => {
  madeUpNetwork(t, () => ({ status: 404 }));
  const head = mrHead({ description: '![a](/uploads/x/a.png)', labels: [{ name: 'bug', color: '', description: '' }] });
  const items = [{ kind: 'note', id: 'n1', discussionId: 'd1', note: note({ body: '![b](https://pictures.example.test/b.png)' }) }, thread({ notes: [note({ body: '![c](https://pictures.example.test/c.png)' })] }), { kind: 'event', id: 'e1', type: 'closed', actor: person(1, 'ann'), createdAt: null, body: 'closed' }];
  const link = linked(head, items);
  const screen = await show(t, link);
  const reads = (): number => link.callsOf('get-gitlab-merge-request').length;
  const frame = await screen.frame();
  assert.match(frame, /● bug/);
  assert.match(frame, /1 session worked on this: v/);
  await screen.press('i');
  assert.match(await screen.frame(), /Picture 1 of 3/);
  // The page's own keys are not the picture's.
  const before = reads();
  await screen.press('.', 'c', 'right', 'r');
  assert.equal(reads(), before);
  assert.deepEqual(screen.hosts.dialogs.asked.get(), []);
  assert.match(await screen.frame(), /Picture 1 of 3/);
  await screen.press('escape');
  // Still the page, not the list under it.
  assert.match(await screen.frame(), /1 session worked on this: v/);
  // Another tab taken by the mouse closes the picture, and the page has its keys again.
  await screen.press('i');
  await screen.click('Commits');
  assert.doesNotMatch(await screen.frame(), /Picture 1 of 3/);
  assert.ok(screen.hints().some((hint) => hint.label === 'actions'));
});

test('a merge request made with no number given leaves the list on screen', async (t) => {
  const link = linkFor(mrHead());
  link.answer('get-gitlab-merge-request-candidates', (_project: unknown, _folder: unknown, params: unknown) => ({
    ok: true,
    more: false,
    kind: field(params, 'kind'),
    items: [
      { name: 'main', default: false },
      { name: 'dev', default: false },
    ],
  }));
  link.answer('edit-gitlab-merge-request', { ok: true, kind: 'create', message: '', result: null });
  const screen = await show(t, link, { projectId: 'p1', focusOn: { new: '1' } });
  await screen.press('home', 'return');
  await answer(screen, '');
  await answer(screen, 'dev');
  await screen.press('home', 'down', 'return');
  await answer(screen, '');
  await answer(screen, 'main');
  await screen.press('ctrl+s');
  assert.match(await screen.frame(), /1 open/);
  assert.equal(link.callsOf('get-gitlab-merge-request').length, 0);
});
