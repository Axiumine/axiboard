// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new merge request (mr-new-page.tsx): its fields, templates, and what GitLab is asked.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { NewMrPage } from '../../../src/views/gitlab/mr-new-page';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { answer, notice, titleOfDialog } from '../screen';
import { field } from './fixtures';

const DONE = '\u0000done';

const ITEMS: Record<string, unknown> = {
  users: [{ id: 1, username: 'ann', name: 'Ann', avatar: null }],
  labels: [{ name: 'bug' }],
  milestones: [{ id: 3, title: 'v1' }],
  branches: [
    { name: 'main', default: true },
    { name: 'feat/add-widgets', default: false },
  ],
};

const candidates = (_project: unknown, _folder: unknown, params: unknown): unknown => {
  const kind = String(field(params, 'kind'));
  if (kind === 'templates') return { ok: true, kind, items: [{ name: 'Bug fix', path: '.gitlab/merge_request_templates/bug.md' }], ref: 'main' };
  if (kind === 'template') return { ok: true, kind, text: 'From the template' };
  return { ok: true, kind, more: false, items: ITEMS[kind] };
};

interface Shown {
  readonly screen: Rendered;
  readonly link: FakeLink;
  readonly made: number[];
}

async function show(t: TestContext, link: FakeLink): Promise<Shown> {
  const made: number[] = [];
  const screen = await renderInShell(<NewMrPage repo={REF} focused onMade={(iid) => made.push(iid)} />, createHosts(link, 'gitlab.mrs', {}), { width: 120, height: 40 });
  t.after(screen.destroy);
  return { screen, link, made };
}

/** Chooses the row that many below the first, and opens it. */
async function open(screen: Rendered, at: number): Promise<void> {
  await screen.press('home', ...Array.from({ length: at }, () => 'down'), 'return');
}

/** Chooses the people, the labels, the milestone and the boxes, then creates it. */
async function fillSides(screen: Rendered): Promise<void> {
  await open(screen, 5);
  await answer(screen, '1');
  await answer(screen, DONE);
  await open(screen, 6);
  await answer(screen, '1');
  await answer(screen, DONE);
  await open(screen, 7);
  await answer(screen, 'bug');
  await answer(screen, DONE);
  await open(screen, 8);
  await answer(screen, '3');
  await open(screen, 9);
  await open(screen, 10);
  await screen.press('space');
  await screen.press('space');
  await open(screen, 11);
  await open(screen, 12);
}

test('every field is chosen from what the project has, and sent as the desktop sends it', async (t) => {
  const link = createFakeLink({ 'get-gitlab-merge-request-candidates': candidates, 'edit-gitlab-merge-request': { ok: true, kind: 'create', message: '', result: { iid: 12 } } });
  const { screen, made } = await show(t, link);
  assert.match(await screen.frame(), /New merge request/);
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Choose the branch the merge request comes from.');

  await open(screen, 0);
  await answer(screen, 'add');
  await answer(screen, 'feat/add-widgets');
  assert.match(await screen.frame(), /Add widgets/);
  await open(screen, 1);
  await answer(screen, null);
  await open(screen, 2);
  await answer(screen, ' My title ');
  await open(screen, 3);
  await answer(screen, '.gitlab/merge_request_templates/bug.md');
  assert.match(await screen.frame(), /From the template/);
  await open(screen, 4);
  assert.match(await screen.frame(), /Describe the merge request/);
  await screen.type(' and more');
  await screen.press('ctrl+s');
  await fillSides(screen);
  assert.deepEqual(made, [12]);
  assert.deepEqual(link.callsOf('edit-gitlab-merge-request')[0]?.[2], {
    kind: 'create',
    sourceBranch: 'feat/add-widgets',
    targetBranch: 'main',
    title: 'My title',
    description: 'From the template and more',
    draft: true,
    squash: true,
    removeSourceBranch: true,
    labels: ['bug'],
    assigneeIds: [1],
    reviewerIds: [1],
    milestoneId: 3,
  });
});

test('people GitLab has more of are asked by name first, and leaving that keeps who was chosen', async (t) => {
  const link = createFakeLink({ 'get-gitlab-merge-request-candidates': (_project: unknown, _folder: unknown, params: unknown) => (field(params, 'kind') === 'users' ? { ok: true, more: true, kind: 'users', items: ITEMS['users'] } : candidates(_project, _folder, params)) });
  const { screen } = await show(t, link);
  await open(screen, 5);
  assert.equal(titleOfDialog(screen), 'Assignees');
  await answer(screen, null);
  assert.equal(titleOfDialog(screen), undefined);
});

test('leaving a question changes nothing, and what cannot be read or made is said', async (t) => {
  const link = createFakeLink({
    'get-gitlab-merge-request-candidates': (_project: unknown, _folder: unknown, params: unknown) => {
      const kind = String(field(params, 'kind'));
      if (kind === 'templates') return { ok: true, kind, ref: 'main' };
      return { ok: false, code: 'forbidden', error: 'no' };
    },
    'edit-gitlab-merge-request': { ok: false, error: 'GitLab said no' },
  });
  const { screen, made } = await show(t, link);
  await open(screen, 0);
  await answer(screen, null);
  await open(screen, 0);
  await answer(screen, '');
  assert.match(notice(screen) ?? '', /Not allowed: no/);
  await open(screen, 2);
  await answer(screen, null);
  await open(screen, 3);
  await screen.press('escape');
  for (const row of [4, 5, 6]) {
    await open(screen, row);
    assert.match(notice(screen) ?? '', /Not allowed: no/);
    assert.equal(titleOfDialog(screen), undefined);
  }
  await open(screen, 7);
  assert.equal(titleOfDialog(screen), undefined);
  assert.deepEqual(made, []);
});

test('the draft is kept, a refusal of GitLab keeps it, and no number is given as 0', async (t) => {
  const branches = [
    { name: 'dev', default: false },
    { name: 'main', default: false },
  ];
  const link = createFakeLink({
    'get-gitlab-merge-request-candidates': (_project: unknown, _folder: unknown, params: unknown) => (field(params, 'kind') === 'branches' ? { ok: true, kind: 'branches', more: false, items: branches } : { ok: false, code: 'network', error: 'offline' }),
    'edit-gitlab-merge-request': { ok: false, error: 'GitLab said no' },
  });
  const { screen, made } = await show(t, link);
  assert.match(await screen.frame(), /The templates could not be read: Cannot reach GitLab: offline/);
  await open(screen, 0);
  await answer(screen, '');
  await answer(screen, 'dev');
  await open(screen, 1);
  await answer(screen, '');
  await answer(screen, 'dev');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'The source and the target branch must differ.');
  await open(screen, 1);
  await answer(screen, '');
  await answer(screen, null);
  await open(screen, 1);
  await answer(screen, '');
  await answer(screen, 'main');
  await open(screen, 2);
  await answer(screen, 'Mine');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'GitLab said no');
  assert.deepEqual(made, []);
  const again = await show(t, link);
  assert.match(await again.screen.frame(), /Mine/);
  link.answer('edit-gitlab-merge-request', { ok: true, kind: 'create', message: '', result: null });
  await again.screen.press('ctrl+s');
  assert.deepEqual(again.made, [0]);
});

test('what was written and chosen stays through a question that is left and a template that cannot be read', async (t) => {
  const templates: unknown[] = [
    { ok: true, kind: 'template' },
    { ok: false, code: 'network', error: 'offline' },
  ];
  let onto = '';
  const link = createFakeLink({
    'get-gitlab-merge-request-candidates': (_project: unknown, _folder: unknown, params: unknown) => {
      const kind = field(params, 'kind');
      if (kind === 'templates') return { ok: true, kind, items: [{ name: 'Bug fix', path: 'bug.md' }], ...(onto ? { ref: onto } : {}) };
      return kind === 'template' ? templates.shift() : candidates(_project, _folder, params);
    },
  });
  const { screen } = await show(t, link);
  await open(screen, 2);
  await answer(screen, 'Mine');
  await open(screen, 0);
  await answer(screen, '');
  await answer(screen, 'feat/add-widgets');
  assert.match(await screen.frame(), /Mine/);
  assert.doesNotMatch(await screen.frame(), /Add widgets/);
  await open(screen, 3);
  await answer(screen, null);
  await open(screen, 3);
  await answer(screen, 'bug.md');
  await open(screen, 3);
  await answer(screen, 'bug.md');
  assert.equal(notice(screen), 'Cannot reach GitLab: offline');
  await open(screen, 5);
  await answer(screen, null);
  assert.equal(titleOfDialog(screen), undefined);
  await open(screen, 8);
  await answer(screen, '3');
  await open(screen, 8);
  await answer(screen, null);
  assert.match(await screen.frame(), /v1/);
  await open(screen, 8);
  await answer(screen, '0');
  assert.match(await screen.frame(), /No milestone/);
  await open(screen, 1);
  await answer(screen, '');
  await answer(screen, 'feat/add-widgets');
  onto = 'main';
  const again = await show(t, link);
  assert.match(await again.screen.frame(), /Into\s+feat\/add-widgets/);
});
