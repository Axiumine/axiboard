// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page and the changes made from it: reading the issue and its notes, a change to GitLab with its line over the
// view, the new issue page and creating the issue.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PATH, flush, head, makeCtl, message, setUpWorld, tearDownWorld, timeline } from '../../../../../testing/gitlab-issues-kit';
import type { World } from '../../../../../testing/gitlab-issues-kit';
import { change, changeIssue, createIssue, loadIssue, openNewIssue, reloadIssue } from './issue-controller';
import { unchecked } from '../../../../../testing/stand-in';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(tearDownWorld);

const note = (id: string) => message(id);

describe('reading an issue', () => {
  test('the first read gives the issue and the first notes', async () => {
    const ctl = makeCtl();
    world.api.getGitlabIssue.mockResolvedValue({ ok: true, issue: head(), timeline: timeline([note('1')], { totalCount: 40, nextPage: 2 }) });
    await loadIssue(ctl, 7);
    expect(world.api.getGitlabIssue).toHaveBeenCalledExactlyOnceWith('p1', PATH, { remote: 'origin', number: 7, page: 1 });
    expect(ctl.detailOf(7)).toMatchObject({ loading: false, error: null, totalCount: 40, nextPage: 2, page: 1 });
    expect(ctl.detailOf(7).head?.title).toBe('Fix the cart');
    expect(ctl.detailOf(7).items).toHaveLength(1);
  });

  test('more adds the next page of notes after the ones read', async () => {
    const ctl = makeCtl();
    await loadIssue(ctl, 7);
    Object.assign(ctl.detailOf(7), { items: [note('1')], nextPage: 2, page: 1 });
    world.api.getGitlabIssue.mockResolvedValue({ ok: true, timeline: timeline([note('2')], { nextPage: null }) });
    await loadIssue(ctl, 7, { more: true });
    expect(world.api.getGitlabIssue).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', number: 7, page: 2 });
    expect(ctl.detailOf(7)).toMatchObject({ page: 2, nextPage: null, loadingMore: false });
    expect(ctl.detailOf(7).items.map((item) => unchecked<{ id: string }>(item).id)).toEqual(['1', '2']);
    expect(ctl.detailOf(7).head?.number).toBe(7);
    await loadIssue(ctl, 7, { more: true });
    expect(world.api.getGitlabIssue).toHaveBeenCalledTimes(2);
  });

  test('an issue that cannot be read says why, and an answer with no timeline is an empty one', async () => {
    const ctl = makeCtl();
    world.api.getGitlabIssue.mockResolvedValue({ ok: false });
    await loadIssue(ctl, 7);
    expect(ctl.detailOf(7).error).toBe('Could not read the issue.');
    world.api.getGitlabIssue.mockResolvedValue({ ok: true, issue: head() });
    await loadIssue(ctl, 7);
    expect(ctl.detailOf(7)).toMatchObject({ error: null, items: [], totalCount: null, nextPage: null });
  });

  test('a read that a newer one overtook is dropped', async () => {
    const ctl = makeCtl();
    let release: (value: unknown) => void = () => {};
    world.api.getGitlabIssue.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const slow = loadIssue(ctl, 7);
    await loadIssue(ctl, 7);
    release({ ok: true, issue: head({ title: 'Old' }), timeline: timeline() });
    await slow;
    expect(ctl.detailOf(7).head?.title).toBe('Fix the cart');
  });

  test('reading again brings the pages of notes that were there back', async () => {
    const ctl = makeCtl();
    Object.assign(ctl.detailOf(7), { page: 3, items: [note('1')] });
    world.api.getGitlabIssue
      .mockResolvedValueOnce({ ok: true, issue: head(), timeline: timeline([note('1')], { nextPage: 2 }) })
      .mockResolvedValueOnce({ ok: true, timeline: timeline([note('2')], { nextPage: 3 }) })
      .mockResolvedValueOnce({ ok: true, timeline: timeline([note('3')], { nextPage: null }) });
    await reloadIssue(ctl, 7);
    expect(ctl.detailOf(7)).toMatchObject({ page: 3, nextPage: null });
    expect(ctl.detailOf(7).items).toHaveLength(3);
    Object.assign(ctl.detailOf(7), { page: 5 });
    world.api.getGitlabIssue.mockResolvedValue({ ok: true, issue: head(), timeline: timeline([], { nextPage: null }) });
    await reloadIssue(ctl, 7);
    expect(ctl.detailOf(7).page).toBe(1);
  });
});

describe('a change', () => {
  test('is saved with a line over the view, which says how it ended, and the list is read again when shown', async () => {
    const ctl = makeCtl();
    const seen: string[] = [];
    ctl.subscribe(() => seen.push(ctl.data.notice?.text ?? ''));
    world.api.editGitlabIssue.mockResolvedValue({ ok: true, message: 'Title saved.' });
    const answer = await change(ctl, { kind: 'title', number: 7, title: 'x' });
    expect(answer.ok).toBe(true);
    expect(world.api.editGitlabIssue).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'title', number: 7, title: 'x' });
    expect(seen).toEqual(['Saving…', 'Title saved.']);
    expect(ctl.data.loadedAt).toBe(0);
    world.api.editGitlabIssue.mockResolvedValue({ ok: true });
    await change(ctl, { kind: 'react' });
    expect(ctl.data.notice).toBeNull();
  });

  test('a refusal is shown in words', async () => {
    const ctl = makeCtl();
    world.api.editGitlabIssue.mockResolvedValue({ error: 'No' });
    expect(await change(ctl, { kind: 'close' })).toEqual({ error: 'No' });
    expect(ctl.data.notice).toEqual({ kind: 'error', text: 'No' });
    world.api.editGitlabIssue.mockResolvedValue({});
    await change(ctl, { kind: 'close' });
    expect(ctl.data.notice?.text).toBe('GitLab did not take the change.');
  });

  test('a change to the open issue reads its page again, a refused one does not', async () => {
    const ctl = makeCtl();
    await changeIssue(ctl, 7, { kind: 'close' });
    expect(world.api.editGitlabIssue).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', number: 7, kind: 'close' });
    expect(world.api.getGitlabIssue).toHaveBeenCalledTimes(1);
    world.api.editGitlabIssue.mockResolvedValue({ error: 'No' });
    await changeIssue(ctl, 7, { kind: 'close' });
    expect(world.api.getGitlabIssue).toHaveBeenCalledTimes(1);
  });
});

describe('the new issue page', () => {
  test('reads the templates once, and offers them before the blank issue', async () => {
    const ctl = makeCtl();
    world.api.getGitlabIssueTemplates.mockResolvedValue({ ok: true, templates: [{ name: 'Bug', title: '', about: '', body: '## Steps' }] });
    await openNewIssue(ctl);
    expect(ctl.data.draft).toMatchObject({ started: false, templatesError: null });
    expect(ctl.data.draft?.templates).toHaveLength(1);
    await openNewIssue(ctl);
    expect(world.api.getGitlabIssueTemplates).toHaveBeenCalledTimes(1);
  });

  test('a project with no template goes straight to the blank issue, and one that cannot be read says so', async () => {
    const ctl = makeCtl();
    world.api.getGitlabIssueTemplates.mockResolvedValue({ ok: true });
    await openNewIssue(ctl);
    expect(ctl.data.draft).toMatchObject({ started: true, templates: [] });
    ctl.data.draft = null;
    world.api.getGitlabIssueTemplates.mockResolvedValue({ error: 'Broke' });
    await openNewIssue(ctl);
    expect(ctl.data.draft).toMatchObject({ started: true, templates: [], templatesError: 'Broke' });
    ctl.data.draft = null;
    world.api.getGitlabIssueTemplates.mockResolvedValue({});
    await openNewIssue(ctl);
    expect(unchecked<{ draft: { templatesError: string } | null }>(ctl.data).draft?.templatesError).toBe('Could not read the templates.');
  });

  test('a draft that was dropped while the templates were read is left alone', async () => {
    const ctl = makeCtl();
    const reading = openNewIssue(ctl);
    ctl.data.draft = null;
    await reading;
    expect(ctl.data.draft).toBeNull();
  });

  test('creating the issue sends the draft and opens its page', async () => {
    const ctl = makeCtl();
    await openNewIssue(ctl);
    Object.assign(ctl.data.draft ?? {}, {
      title: 'New',
      body: 'Text',
      labels: [{ name: 'bug' }],
      assignees: [{ id: '10' }],
      milestone: { id: '5' },
      confidential: true,
    });
    world.api.editGitlabIssue.mockResolvedValue({ ok: true, message: 'Issue created.', result: { iid: 9 } });
    expect((await createIssue(ctl)).ok).toBe(true);
    expect(world.api.editGitlabIssue).toHaveBeenCalledWith('p1', PATH, {
      remote: 'origin',
      kind: 'create',
      title: 'New',
      body: 'Text',
      labels: ['bug'],
      assigneeIds: ['10'],
      milestoneId: '5',
      confidential: true,
    });
    expect(ctl.data).toMatchObject({ draft: null, view: { kind: 'issue', number: 9 } });
    await flush();
  });

  test('a bare issue is created without the optional fields, and the list opens when the number is not known', async () => {
    const ctl = makeCtl();
    await openNewIssue(ctl);
    Object.assign(ctl.data.draft ?? {}, { title: 'New' });
    world.api.editGitlabIssue.mockResolvedValue({ ok: true, result: null });
    await createIssue(ctl);
    expect(world.api.editGitlabIssue).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'create', title: 'New', body: '', labels: [], assigneeIds: [] });
    expect(ctl.data.view).toEqual({ kind: 'list' });
  });

  test('a refused issue stays a draft, and there is nothing to create without one', async () => {
    const ctl = makeCtl();
    expect(await createIssue(ctl)).toEqual({ error: 'There is no issue to create.' });
    await openNewIssue(ctl);
    world.api.editGitlabIssue.mockResolvedValue({ error: 'No' });
    expect(await createIssue(ctl)).toEqual({ error: 'No' });
    expect(ctl.data.draft).not.toBeNull();
  });
});
