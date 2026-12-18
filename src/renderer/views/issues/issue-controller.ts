// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page and the changes made from it: reading the issue and its timeline (a page of it at a time),
// every change to GitHub (edit-issue), and the new issue page's reading and creating. They take the controller
// that holds the state (controller.ts), so its views repaint.
import { ask, withRemote } from './api';
import type { IssuesController } from './controller';
import type { Answer, DetailAnswer, IssueDetail, IssueTemplate } from './model';
import { newIssueDraft } from './model';

/** The most pages of a timeline read again after a change. */
const MAX_REREAD_PAGES = 10;

const EMPTY_TIMELINE = { items: [], totalCount: 0, hasNextPage: false, endCursor: null };

function applyDetail(detail: IssueDetail, answer: DetailAnswer, more: boolean): void {
  if (!answer.ok) {
    detail.error = answer.error || 'Could not read the issue.';
    return;
  }
  if (answer.issue) detail.head = answer.issue;
  const timeline = answer.timeline ?? EMPTY_TIMELINE;
  detail.items = more ? [...detail.items, ...timeline.items] : timeline.items;
  Object.assign(detail, { totalCount: timeline.totalCount, hasNextPage: timeline.hasNextPage, endCursor: timeline.endCursor, error: null });
}

/** An issue's page: the issue and the first page of its timeline, or (more) the next page of it. */
export async function loadIssue(ctl: IssuesController, path: string, number: number, { more = false } = {}): Promise<void> {
  const data = ctl.repoData(path);
  const detail = ctl.detailOf(path, number);
  const request = ++detail.request;
  detail.loading = !more;
  detail.loadingMore = more;
  detail.error = null;
  ctl.bump();
  const answer = await ask<DetailAnswer>('getIssue', ctl.project.id, path, withRemote(data.remote, { number, ...(more && { after: detail.endCursor }) }));
  if (detail.request !== request) return;
  detail.loading = false;
  detail.loadingMore = false;
  applyDetail(detail, answer, more);
  ctl.bump();
}

/** The page read again as it was, as far as it was read: the pages that were there come back. */
export async function reloadIssue(ctl: IssuesController, path: string, number: number): Promise<void> {
  const detail = ctl.detailOf(path, number);
  const wanted = detail.items.length;
  await loadIssue(ctl, path, number);
  for (let page = 1; page < MAX_REREAD_PAGES && !detail.error && detail.hasNextPage && detail.items.length < wanted; page++) {
    await loadIssue(ctl, path, number, { more: true });
  }
}

/** One change to GitHub: a line over the view says what is going on and how it ended; the list is read again when it is shown. */
export async function change(ctl: IssuesController, path: string, params: Record<string, unknown>): Promise<Answer> {
  const data = ctl.repoData(path);
  ctl.notice(path, { kind: 'busy', text: 'Saving…' });
  const answer = await ask('editIssue', ctl.project.id, path, withRemote(data.remote, params));
  if (!answer.ok) {
    ctl.notice(path, { kind: 'error', text: answer.error || 'GitHub did not take the change.' });
    return answer;
  }
  ctl.notice(path, typeof answer.message === 'string' && answer.message ? { kind: 'ok', text: answer.message } : null);
  data.loadedAt = 0;
  return answer;
}

/** A change to the open issue, then its page read again. */
export async function changeIssue(ctl: IssuesController, path: string, number: number, params: Record<string, unknown>): Promise<Answer> {
  const answer = await change(ctl, path, params);
  if (answer.ok) await reloadIssue(ctl, path, number);
  return answer;
}

/** The new issue page: its draft, and the repository's templates. */
export async function openNewIssue(ctl: IssuesController, path: string): Promise<void> {
  const data = ctl.repoData(path);
  const draft = data.draft || newIssueDraft(data.repoId);
  data.draft = draft;
  if (draft.templates) return;
  const answer = await ask('getIssueTemplates', ctl.project.id, path, withRemote(data.remote));
  if (data.draft !== draft) return;
  draft.repoId = (answer.repoId as string | undefined) || draft.repoId;
  draft.templates = answer.ok ? (answer.templates as IssueTemplate[] | undefined) || [] : [];
  draft.templatesError = answer.ok ? null : answer.error || 'Could not read the templates.';
  // Nothing to choose from: the blank issue is the one to write.
  draft.started = !draft.templates.length;
  ctl.bump();
}

/** The issue written on the new issue page is made on GitHub, and its page opens. */
export async function createIssue(ctl: IssuesController, path: string): Promise<Answer> {
  const data = ctl.repoData(path);
  const draft = data.draft;
  if (!draft) return { error: 'There is no issue to create.' };
  const answer = await change(ctl, path, {
    kind: 'create', repositoryId: draft.repoId, title: draft.title, body: draft.body,
    labelIds: draft.labels.map(label => label.id), assigneeIds: draft.assignees.map(person => person.id), ...(draft.milestone && { milestoneId: draft.milestone.id }),
  });
  if (!answer.ok) return answer;
  const created = (answer.result as { createIssue?: { issue?: { number?: number } } } | undefined)?.createIssue?.issue?.number;
  data.draft = null;
  ctl.go(path, created ? { kind: 'issue', number: created } : { kind: 'list' });
  return answer;
}
