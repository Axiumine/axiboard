// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page and the changes made from it: reading it a page at a time, reading it again after a change,
// every change to GitHub, and the new issue page, against a canned window.api.
// Run: npx vitest run src/renderer/views/issues/issue-controller.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { IssuesController } from './controller';
import { change, changeIssue, createIssue, loadIssue, openNewIssue, reloadIssue } from './issue-controller';
import { newIssueDraft, resetIssuesTabState } from './model';
import type { DetailAnswer, IssueHead, IssueTemplate, Message, Notice, TimelineItem } from './model';
import { pageDeps } from './page-deps';
import { partly } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';

const untouched = { ...pageDeps };
const project = { id: 'p1' };
const PATH = '/code/widgets';

const api = { getIssue: vi.fn(), getIssues: vi.fn(), editIssue: vi.fn(), getIssueTemplates: vi.fn() };

beforeEach(() => {
  resetIssuesTabState();
  vi.resetAllMocks();
  Object.assign(window, { api: api });
  api.getIssue.mockResolvedValue({ ok: true });
  api.getIssues.mockResolvedValue({ ok: true, items: [] });
  api.editIssue.mockResolvedValue({ ok: true });
  api.getIssueTemplates.mockResolvedValue({ ok: true, templates: [] });
  Object.assign(pageDeps, { savedRemote: () => null, saveRemote: vi.fn() });
});

afterEach(() => {
  Object.assign(pageDeps, untouched);
});

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const newCtl = (): IssuesController => new IssuesController(project);

const head = (number: number, title = `Issue ${number}`): IssueHead => partly<IssueHead>({ id: `I_${number}`, number, title });

const comment = (id: string): TimelineItem => partly<Message>({ kind: 'comment', id });

const timeline = (ids: string[], extra: Partial<NonNullable<DetailAnswer['timeline']>> = {}): NonNullable<DetailAnswer['timeline']> => ({ items: ids.map(comment), totalCount: 5, hasNextPage: false, endCursor: null, ...extra });

const detailAnswer = (ids: string[], extra: Partial<NonNullable<DetailAnswer['timeline']>> = {}): DetailAnswer => ({ ok: true, issue: head(3), timeline: timeline(ids, extra) });

const idsOf = (items: TimelineItem[]): unknown[] => items.map((item) => fieldsOf(item).id);

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('loadIssue', () => {
  test('reads the issue and the first page of its timeline, with the number and no cursor', async () => {
    api.getIssue.mockResolvedValue(detailAnswer(['a', 'b'], { hasNextPage: true, endCursor: 'c2' }));
    const ctl = newCtl();
    const loading = loadIssue(ctl, PATH, 3);
    const detail = ctl.detailOf(PATH, 3);
    expect(detail).toMatchObject({ loading: true, loadingMore: false, error: null });
    await loading;
    expect(api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 3 });
    expect(detail).toMatchObject({ loading: false, loadingMore: false, totalCount: 5, hasNextPage: true, endCursor: 'c2', error: null });
    expect(detail.head?.number).toBe(3);
    expect(idsOf(detail.items)).toEqual(['a', 'b']);
  });

  test('names the remote when one was chosen', async () => {
    const ctl = newCtl();
    ctl.repoData(PATH).remote = 'upstream';
    await loadIssue(ctl, PATH, 3);
    expect(api.getIssue).toHaveBeenCalledWith('p1', PATH, { remote: 'upstream', number: 3 });
  });

  test('more reads the next page, after the cursor, and adds it to what was read', async () => {
    const ctl = newCtl();
    api.getIssue.mockResolvedValueOnce(detailAnswer(['a'], { hasNextPage: true, endCursor: 'c1' }));
    await loadIssue(ctl, PATH, 3);
    const detail = ctl.detailOf(PATH, 3);
    const next = deferred<DetailAnswer>();
    api.getIssue.mockReturnValueOnce(next.promise);
    const more = loadIssue(ctl, PATH, 3, { more: true });
    expect(detail).toMatchObject({ loading: false, loadingMore: true });
    expect(api.getIssue).toHaveBeenLastCalledWith('p1', PATH, { number: 3, after: 'c1' });
    next.resolve(detailAnswer(['b'], { totalCount: 2 }));
    await more;
    expect(idsOf(detail.items)).toEqual(['a', 'b']);
    expect(detail).toMatchObject({ loadingMore: false, hasNextPage: false, endCursor: null, totalCount: 2 });
  });

  test('an answer without the issue keeps the one it had, and one without a timeline is an empty one', async () => {
    const ctl = newCtl();
    await loadIssue(ctl, PATH, 3);
    const detail = ctl.detailOf(PATH, 3);
    expect(detail).toMatchObject({ head: null, items: [], totalCount: 0, hasNextPage: false, endCursor: null, error: null });
    api.getIssue.mockResolvedValueOnce(detailAnswer(['a']));
    await loadIssue(ctl, PATH, 3);
    api.getIssue.mockResolvedValueOnce({ ok: true });
    await loadIssue(ctl, PATH, 3);
    expect(detail.head?.number).toBe(3);
    expect(detail.items).toEqual([]);
  });

  test("an error is kept, in main's words or in ours, with the issue that was shown", async () => {
    const ctl = newCtl();
    api.getIssue.mockResolvedValueOnce(detailAnswer(['a']));
    await loadIssue(ctl, PATH, 3);
    const detail = ctl.detailOf(PATH, 3);
    api.getIssue.mockResolvedValueOnce({ error: 'Not found' });
    await loadIssue(ctl, PATH, 3);
    expect(detail).toMatchObject({ error: 'Not found', loading: false });
    expect(detail.head?.number).toBe(3);
    expect(idsOf(detail.items)).toEqual(['a']);
    api.getIssue.mockResolvedValueOnce({ ok: false });
    await loadIssue(ctl, PATH, 3);
    expect(detail.error).toBe('Could not read the issue.');
  });

  test('an answer that a newer read overtook is dropped', async () => {
    const ctl = newCtl();
    const older = deferred<DetailAnswer>();
    api.getIssue.mockReturnValueOnce(older.promise);
    const first = loadIssue(ctl, PATH, 3);
    api.getIssue.mockResolvedValueOnce(detailAnswer(['new']));
    await loadIssue(ctl, PATH, 3);
    older.resolve(detailAnswer(['old']));
    await first;
    expect(idsOf(ctl.detailOf(PATH, 3).items)).toEqual(['new']);
  });

  test('draws when the read starts and when it ends', async () => {
    const ctl = newCtl();
    const heard = vi.fn();
    ctl.subscribe(heard);
    await loadIssue(ctl, PATH, 3);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe('reloadIssue', () => {
  const pages = (count: number): void => {
    for (let page = 1; page <= count; page++) {
      api.getIssue.mockResolvedValueOnce(detailAnswer([`p${page}`], { hasNextPage: page < count, endCursor: `c${page}` }));
    }
  };

  test('reads the pages that were there until as many items are back', async () => {
    const ctl = newCtl();
    const detail = ctl.detailOf(PATH, 3);
    detail.items = ['a', 'b', 'c'].map(comment);
    pages(5);
    await reloadIssue(ctl, PATH, 3);
    expect(api.getIssue).toHaveBeenCalledTimes(3);
    expect(api.getIssue).toHaveBeenNthCalledWith(1, 'p1', PATH, { number: 3 });
    expect(api.getIssue).toHaveBeenNthCalledWith(2, 'p1', PATH, { number: 3, after: 'c1' });
    expect(api.getIssue).toHaveBeenNthCalledWith(3, 'p1', PATH, { number: 3, after: 'c2' });
    expect(idsOf(detail.items)).toEqual(['p1', 'p2', 'p3']);
  });

  test('reads only the first page when that is all that was there', async () => {
    const ctl = newCtl();
    ctl.detailOf(PATH, 3).items = [comment('a')];
    pages(3);
    await reloadIssue(ctl, PATH, 3);
    expect(api.getIssue).toHaveBeenCalledTimes(1);
  });

  test('stops when there is no next page, though fewer items came back', async () => {
    const ctl = newCtl();
    ctl.detailOf(PATH, 3).items = ['a', 'b', 'c'].map(comment);
    pages(2);
    await reloadIssue(ctl, PATH, 3);
    expect(api.getIssue).toHaveBeenCalledTimes(2);
  });

  test('reads at most ten pages', async () => {
    const ctl = newCtl();
    ctl.detailOf(PATH, 3).items = Array.from({ length: 100 }, (_, index) => comment(`x${index}`));
    api.getIssue.mockImplementation(() => Promise.resolve(detailAnswer(['y'], { hasNextPage: true, endCursor: 'next' })));
    await reloadIssue(ctl, PATH, 3);
    expect(api.getIssue).toHaveBeenCalledTimes(10);
  });

  test('stops on an error', async () => {
    const ctl = newCtl();
    ctl.detailOf(PATH, 3).items = ['a', 'b', 'c'].map(comment);
    api.getIssue.mockResolvedValueOnce(detailAnswer(['p1'], { hasNextPage: true, endCursor: 'c1' }));
    api.getIssue.mockResolvedValueOnce({ error: 'Broke' });
    await reloadIssue(ctl, PATH, 3);
    expect(api.getIssue).toHaveBeenCalledTimes(2);
    expect(ctl.detailOf(PATH, 3).error).toBe('Broke');
  });

  test('stops at once when the first page is an error', async () => {
    const ctl = newCtl();
    ctl.detailOf(PATH, 3).items = ['a', 'b'].map(comment);
    api.getIssue.mockResolvedValueOnce({ error: 'Broke' });
    await reloadIssue(ctl, PATH, 3);
    expect(api.getIssue).toHaveBeenCalledTimes(1);
  });
});

describe('change', () => {
  test('says it is saving while main works, and sends the params with the remote when there is one', async () => {
    const ctl = newCtl();
    ctl.repoData(PATH).remote = 'origin';
    const seen: (Notice | null)[] = [];
    ctl.subscribe(() => seen.push(ctl.repoData(PATH).notice));
    const done = deferred<{ ok: boolean }>();
    api.editIssue.mockReturnValueOnce(done.promise);
    const changing = change(ctl, PATH, { kind: 'title', title: 'New' });
    expect(seen).toEqual([{ kind: 'busy', text: 'Saving…' }]);
    expect(api.editIssue).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'title', title: 'New' });
    done.resolve({ ok: true });
    expect(await changing).toEqual({ ok: true });
  });

  test("an error is shown in main's words, or in ours, and returned, and the list is left as it was", async () => {
    const ctl = newCtl();
    const data = ctl.repoData(PATH);
    data.loadedAt = 123;
    api.editIssue.mockResolvedValueOnce({ error: 'Not allowed' });
    expect(await change(ctl, PATH, {})).toEqual({ error: 'Not allowed' });
    expect(data.notice).toEqual({ kind: 'error', text: 'Not allowed' });
    api.editIssue.mockResolvedValueOnce({ ok: false });
    expect(await change(ctl, PATH, {})).toEqual({ ok: false });
    expect(data.notice).toEqual({ kind: 'error', text: 'GitHub did not take the change.' });
    expect(data.loadedAt).toBe(123);
  });

  test('a message of main is shown as the result, and the list is marked to be read again', async () => {
    const ctl = newCtl();
    const data = ctl.repoData(PATH);
    data.loadedAt = 123;
    api.editIssue.mockResolvedValueOnce({ ok: true, message: 'Issue closed.' });
    await change(ctl, PATH, {});
    expect(data.notice).toEqual({ kind: 'ok', text: 'Issue closed.' });
    expect(data.loadedAt).toBe(0);
  });

  test.each([[{ ok: true }], [{ ok: true, message: '' }], [{ ok: true, message: 7 }]])('with %j there is no result line to show', async (answer) => {
    const ctl = newCtl();
    ctl.notice(PATH, { kind: 'busy', text: 'Old' });
    api.editIssue.mockResolvedValueOnce(answer);
    await change(ctl, PATH, {});
    expect(ctl.repoData(PATH).notice).toBeNull();
  });
});

describe('changeIssue', () => {
  test('reads the page again after a change that went through', async () => {
    const ctl = newCtl();
    api.getIssue.mockResolvedValue(detailAnswer(['a']));
    const answer = await changeIssue(ctl, PATH, 3, { kind: 'title' });
    expect(answer).toEqual({ ok: true });
    expect(api.getIssue).toHaveBeenCalledTimes(1);
    expect(idsOf(ctl.detailOf(PATH, 3).items)).toEqual(['a']);
  });

  test('does not read it again after one that failed, and answers the error', async () => {
    const ctl = newCtl();
    api.editIssue.mockResolvedValueOnce({ error: 'No' });
    expect(await changeIssue(ctl, PATH, 3, {})).toEqual({ error: 'No' });
    expect(api.getIssue).not.toHaveBeenCalled();
  });
});

describe('openNewIssue', () => {
  const template: IssueTemplate = { name: 'Bug', title: 'Bug: ', about: 'A bug', body: 'What happened?' };

  test('starts a draft for the repository and reads the templates', async () => {
    api.getIssueTemplates.mockResolvedValue({ ok: true, repoId: 'R_9', templates: [template] });
    const ctl = newCtl();
    ctl.repoData(PATH).repoId = 'R_1';
    ctl.repoData(PATH).remote = 'origin';
    const opening = openNewIssue(ctl, PATH);
    expect(ctl.repoData(PATH).draft).toMatchObject({ repoId: 'R_1', templates: null });
    await opening;
    expect(api.getIssueTemplates).toHaveBeenCalledWith('p1', PATH, { remote: 'origin' });
    expect(ctl.repoData(PATH).draft).toMatchObject({ repoId: 'R_9', templates: [template], templatesError: null, started: false });
  });

  test('with no template to choose from the blank issue is the one to write', async () => {
    api.getIssueTemplates.mockResolvedValue({ ok: true });
    const ctl = newCtl();
    ctl.repoData(PATH).repoId = 'R_1';
    await openNewIssue(ctl, PATH);
    expect(ctl.repoData(PATH).draft).toMatchObject({ repoId: 'R_1', templates: [], templatesError: null, started: true });
  });

  test("a failed read leaves the blank issue, with the error in main's words or in ours", async () => {
    const ctl = newCtl();
    api.getIssueTemplates.mockResolvedValueOnce({ error: 'No network' });
    await openNewIssue(ctl, PATH);
    expect(ctl.repoData(PATH).draft).toMatchObject({ templates: [], templatesError: 'No network', started: true });
    ctl.repoData(PATH).draft = null;
    api.getIssueTemplates.mockResolvedValueOnce({ ok: false });
    await openNewIssue(ctl, PATH);
    expect(ctl.repoData(PATH).draft?.templatesError).toBe('Could not read the templates.');
  });

  test('reads the templates once: with them in, the page is only shown again', async () => {
    const ctl = newCtl();
    await openNewIssue(ctl, PATH);
    const draft = ctl.repoData(PATH).draft;
    await openNewIssue(ctl, PATH);
    expect(api.getIssueTemplates).toHaveBeenCalledTimes(1);
    expect(ctl.repoData(PATH).draft).toBe(draft);
  });

  test('keeps the draft that was typed', async () => {
    const ctl = newCtl();
    const typed = newIssueDraft('R_1');
    typed.title = 'Half written';
    ctl.repoData(PATH).draft = typed;
    await openNewIssue(ctl, PATH);
    expect(ctl.repoData(PATH).draft).toBe(typed);
    expect(typed.title).toBe('Half written');
    expect(typed.templates).toEqual([]);
  });

  test('a draft that was replaced while the templates were read is left alone', async () => {
    const ctl = newCtl();
    const late = deferred<unknown>();
    api.getIssueTemplates.mockReturnValueOnce(late.promise);
    const opening = openNewIssue(ctl, PATH);
    const replaced = newIssueDraft('R_2');
    ctl.repoData(PATH).draft = replaced;
    const heard = vi.fn();
    ctl.subscribe(heard);
    late.resolve({ ok: true, templates: [template] });
    await opening;
    expect(replaced.templates).toBeNull();
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('createIssue', () => {
  const written = (ctl: IssuesController, extra: Record<string, unknown> = {}): void => {
    ctl.repoData(PATH).draft = Object.assign(
      newIssueDraft('R_1'),
      {
        title: 'It breaks',
        body: 'Steps',
        labels: [
          { id: 'L1', name: 'bug', color: 'f00' },
          { id: 'L2', name: 'ui', color: '00f' },
        ],
        assignees: [{ id: 'U1', login: 'ann', avatar: null }],
      },
      extra,
    );
  };

  test('with no draft there is nothing to create', async () => {
    const ctl = newCtl();
    expect(await createIssue(ctl, PATH)).toEqual({ error: 'There is no issue to create.' });
    expect(api.editIssue).not.toHaveBeenCalled();
  });

  test('sends the draft with the ids of its labels and people, and no milestone when it has none', async () => {
    const ctl = newCtl();
    written(ctl);
    await createIssue(ctl, PATH);
    expect(api.editIssue).toHaveBeenCalledWith('p1', PATH, {
      kind: 'create',
      repositoryId: 'R_1',
      title: 'It breaks',
      body: 'Steps',
      labelIds: ['L1', 'L2'],
      assigneeIds: ['U1'],
    });
  });

  test("sends the milestone's id when it has one", async () => {
    const ctl = newCtl();
    written(ctl, { milestone: { id: 'M1', number: 1, title: 'v1' } });
    await createIssue(ctl, PATH);
    expect(api.editIssue.mock.lastCall?.[2]).toMatchObject({ kind: 'create', milestoneId: 'M1' });
  });

  test('opens the page of the issue made, and drops the draft', async () => {
    api.editIssue.mockResolvedValue({ ok: true, result: { createIssue: { issue: { number: 12 } } } });
    api.getIssue.mockResolvedValue(detailAnswer(['a']));
    const ctl = newCtl();
    written(ctl);
    const answer = await createIssue(ctl, PATH);
    expect(answer.ok).toBe(true);
    expect(ctl.repoData(PATH)).toMatchObject({ draft: null, page: { kind: 'issue', number: 12 } });
    await flush();
    expect(api.getIssue).toHaveBeenCalledWith('p1', PATH, { number: 12 });
  });

  test.each([[{ ok: true }], [{ ok: true, result: {} }], [{ ok: true, result: { createIssue: { issue: {} } } }]])('with %j (no number) the list is shown', async (answer) => {
    api.editIssue.mockResolvedValue(answer);
    const ctl = newCtl();
    ctl.repoData(PATH).page = { kind: 'new' };
    written(ctl);
    await createIssue(ctl, PATH);
    expect(ctl.repoData(PATH)).toMatchObject({ draft: null, page: { kind: 'list' } });
    await flush();
  });

  test('a failure is returned, and the draft stays for another try', async () => {
    api.editIssue.mockResolvedValue({ error: 'Title is required' });
    const ctl = newCtl();
    ctl.repoData(PATH).page = { kind: 'new' };
    written(ctl);
    const draft = ctl.repoData(PATH).draft;
    expect(await createIssue(ctl, PATH)).toEqual({ error: 'Title is required' });
    expect(ctl.repoData(PATH).draft).toBe(draft);
    expect(ctl.repoData(PATH).page).toEqual({ kind: 'new' });
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'Title is required' });
  });
});
