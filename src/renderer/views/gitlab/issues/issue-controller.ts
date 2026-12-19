// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page and the changes made from it: reading the issue and its notes (a page of them at a time), every
// change to GitLab (edit-gitlab-issue), and the new issue page's reading and creating. They take the controller that
// holds the state (controller.ts), so its views repaint.
import { ask } from './api';
import type { IssuesController } from './controller';
import type { Answer, DetailAnswer, IssueDetail, IssueTemplate } from './model';
import { newIssueDraft } from './model';

const EMPTY_TIMELINE = { items: [], totalCount: null, nextPage: null };

function applyDetail(detail: IssueDetail, answer: DetailAnswer, more: boolean): void {
  if (!answer.ok) {
    detail.error = answer.error || 'Could not read the issue.';
    return;
  }
  if (answer.issue) detail.head = answer.issue;
  const timeline = answer.timeline ?? EMPTY_TIMELINE;
  detail.items = more ? [...detail.items, ...timeline.items] : timeline.items;
  Object.assign(detail, { totalCount: timeline.totalCount, nextPage: timeline.nextPage, page: more ? detail.page + 1 : 1, error: null });
}

/** An issue's page: the issue and the first page of its notes, or (more) the next page of them. */
export async function loadIssue(ctl: IssuesController, number: number, { more = false } = {}): Promise<void> {
  const detail = ctl.detailOf(number);
  if (more && !detail.nextPage) return;
  const request = ++detail.request;
  detail.loading = !more;
  detail.loadingMore = more;
  detail.error = null;
  ctl.bump();
  const answer = await ask<DetailAnswer>('getGitlabIssue', ctl.project.id, ctl.path, ctl.opts({ number, page: more ? detail.nextPage : 1 }));
  if (detail.request !== request) return;
  detail.loading = false;
  detail.loadingMore = false;
  applyDetail(detail, answer, more);
  ctl.bump();
}

/** The page read again as it was, as far as it was read: the pages of notes that were there come back. */
export async function reloadIssue(ctl: IssuesController, number: number): Promise<void> {
  const detail = ctl.detailOf(number);
  const wanted = detail.page;
  await loadIssue(ctl, number);
  while (detail.page < wanted && detail.nextPage && !detail.error) await loadIssue(ctl, number, { more: true });
}

/** One change to GitLab: a line over the view says what is going on and how it ended; the list is read again when it is shown. */
export async function change(ctl: IssuesController, params: Record<string, unknown>): Promise<Answer> {
  ctl.notice({ kind: 'busy', text: 'Saving…' });
  const answer = await ask('editGitlabIssue', ctl.project.id, ctl.path, ctl.opts(params));
  if (!answer.ok) {
    ctl.notice({ kind: 'error', text: answer.error || 'GitLab did not take the change.' });
    return answer;
  }
  ctl.notice(typeof answer.message === 'string' && answer.message ? { kind: 'ok', text: answer.message } : null);
  ctl.data.loadedAt = 0;
  return answer;
}

/** A change to the open issue, then its page read again. */
export async function changeIssue(ctl: IssuesController, number: number, params: Record<string, unknown>): Promise<Answer> {
  const answer = await change(ctl, { number, ...params });
  if (answer.ok) await reloadIssue(ctl, number);
  return answer;
}

/** The new issue page: its draft, and the project's templates. */
export async function openNewIssue(ctl: IssuesController): Promise<void> {
  const { data } = ctl;
  const draft = data.draft ?? newIssueDraft();
  data.draft = draft;
  if (draft.templates) return;
  const answer = await ask('getGitlabIssueTemplates', ctl.project.id, ctl.path, ctl.opts());
  if (data.draft !== draft) return;
  draft.templates = answer.ok ? (answer.templates as IssueTemplate[] | undefined) ?? [] : [];
  draft.templatesError = answer.ok ? null : answer.error || 'Could not read the templates.';
  // Nothing to choose from: the blank issue is the one to write.
  draft.started = !draft.templates.length;
  ctl.bump();
}

/** The issue written on the new issue page is made on GitLab, and its page opens. */
export async function createIssue(ctl: IssuesController): Promise<Answer> {
  const { data } = ctl;
  const draft = data.draft;
  if (!draft) return { error: 'There is no issue to create.' };
  const answer = await change(ctl, {
    kind: 'create', title: draft.title, body: draft.body, labels: draft.labels.map(label => label.name), assigneeIds: draft.assignees.map(person => person.id),
    ...(draft.milestone && { milestoneId: draft.milestone.id }), ...(draft.confidential && { confidential: true }),
  });
  if (!answer.ok) return answer;
  const created = (answer.result as { iid?: number } | null)?.iid;
  data.draft = null;
  ctl.go(created ? { kind: 'issue', number: created } : { kind: 'list' });
  return answer;
}
