// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issues-detail.ts — what an issue shows, as GitLab's issue page does: the issue itself (state, description,
// labels, assignees, milestone, due date, weight, the merge requests that mention it, what the account may do), and
// one page of its notes, oldest first: the users' notes as messages with their reactions, the system notes as the
// events between them. What the sidebar picks from and the new issue's templates are issues-pick.ts.

import { projectEndpoint, restGet } from './api';
import type { RestOk, RestResult } from './api';
import { NOT_FOUND, badRequest, flag, labelOf, list, milestoneOf, num, obj, personOf, rec, str, summary, targetFor, text, validNumber } from './issues-common';
import type { Failure, Json, Label } from './issues-common';
import { eventsOf, messageOf, namesLabels, reactionsOf } from './issues-notes';
import type { Message, TimelineEvent, Viewer } from './issues-notes';
import { viewerFor } from './issues-viewer';
import type { ProjectTarget } from './remote';

const NOTES_PAGE = 30;
const AWARD_BATCH = 6;
const MAX_RELATED = 20;

/** What the account may do with the issue; `write` stands for what GitLab gives the project's reporters and above. */
export interface Can {
  update: boolean;
  close: boolean;
  reopen: boolean;
  react: boolean;
  write: boolean;
  delete: boolean;
  comment: boolean;
}

const REPORTER = 20;
const GUEST = 10;
const OWNER = 50;

/** What `viewer` may do with an issue written by `authorId`, `locked` or not. */
export function canOf(viewer: Viewer | null, authorId: string, locked: boolean): Can {
  if (!viewer) return { update: false, close: false, reopen: false, react: false, write: false, delete: false, comment: false };
  const write = viewer.admin || viewer.level >= REPORTER;
  const own = write || viewer.id === authorId;
  return {
    update: own,
    close: own,
    reopen: own,
    react: true,
    write,
    delete: viewer.admin || viewer.level >= OWNER,
    comment: !locked || viewer.admin || viewer.level >= GUEST,
  };
}

const answerList = (answer: RestResult<unknown> | null): unknown[] => (answer && !('error' in answer) ? list(answer.json) : []);

/** Runs `work` on every item, `size` at a time. */
async function inBatches<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const done: R[] = [];
  for (let at = 0; at < items.length; at += size) done.push(...(await Promise.all(items.slice(at, at + size).map(work))));
  return done;
}

/** The awards of what `base` names (the issue, or one of its notes); none when they cannot be read. */
async function awardsOf(target: ProjectTarget, base: string): Promise<unknown[]> {
  return answerList(await restGet(target, projectEndpoint(target, `${base}/award_emoji?per_page=100`)));
}

/** The labels of the project by their id, for the system notes that name them (`added ~12 label`). */
async function labelsById(target: ProjectTarget, seed: unknown[]): Promise<Map<string, Label>> {
  const known = new Map<string, Label>();
  const add = (value: unknown): void => {
    const raw = rec(value);
    if (raw) known.set(String(num(raw.id)), labelOf(raw));
  };
  seed.forEach(add);
  const more = await restGet(target, projectEndpoint(target, '/labels?per_page=100&include_ancestor_groups=true'));
  answerList(more).forEach(add);
  return known;
}

/** The notes of one page as the view's timeline items. */
async function timelineOf({ target, base, url, viewer, seed }: { target: ProjectTarget; base: string; url: string; viewer: Viewer | null; seed: unknown[] }, notes: unknown[]) {
  const sources = notes.map(obj);
  const known = sources.some((note) => flag(note.system) && namesLabels(str(note.body))) ? await labelsById(target, seed) : new Map<string, Label>();
  const awards = await inBatches(sources, AWARD_BATCH, (note) => (flag(note.system) ? Promise.resolve([]) : awardsOf(target, `${base}/notes/${num(note.id)}`)));
  const items: (Message | TimelineEvent)[] = [];
  sources.forEach((note, at) => {
    if (flag(note.system)) items.push(...eventsOf(target.host, note, known));
    else items.push(messageOf(target.host, String(num(note.id)), note, { url: `${url}#note_${num(note.id)}`, viewer, reactions: reactionsOf(awards[at], viewer) }));
  });
  return items;
}

function relatedOf(host: string, answer: RestResult<unknown>) {
  return answerList(answer)
    .slice(0, MAX_RELATED)
    .map((value) => {
      const mr = obj(value);
      return { number: num(mr.iid), title: str(mr.title), url: str(mr.web_url), state: str(mr.state), draft: flag(mr.draft), author: personOf(host, mr.author).login };
    });
}

/** The issue itself, as its page shows it. */
function headOf(target: ProjectTarget, issue: Json, viewer: Viewer | null, extras: { awards: unknown[]; related: ReturnType<typeof relatedOf> }) {
  const author = personOf(target.host, issue.author);
  const url = str(issue.web_url);
  const locked = flag(issue.discussion_locked);
  return {
    number: num(issue.iid),
    id: 'description',
    title: str(issue.title),
    url,
    state: issue.state === 'closed' ? ('CLOSED' as const) : ('OPEN' as const),
    locked,
    confidential: flag(issue.confidential),
    createdAt: text(issue.created_at),
    closedAt: text(issue.closed_at),
    dueDate: text(issue.due_date),
    weight: typeof issue.weight === 'number' ? issue.weight : null,
    type: str(issue.issue_type) || 'issue',
    reference: str(rec(issue.references)?.full),
    message: messageOf(target.host, 'description', { ...issue, body: str(issue.description) }, { url, viewer, reactions: reactionsOf(extras.awards, viewer) }),
    commentCount: num(issue.user_notes_count),
    labels: list(issue.labels).map(labelOf),
    assignees: list(issue.assignees).map((user) => personOf(target.host, user)),
    milestone: milestoneOf(issue.milestone),
    relatedMergeRequests: extras.related,
    can: canOf(viewer, author.id, locked),
  };
}

async function readIssue(target: ProjectTarget, number: number): Promise<{ failure: { error: string; code: string } } | { issue: Json }> {
  const answer = await restGet(target, projectEndpoint(target, `/issues?iids[]=${number}&with_labels_details=true`));
  if ('error' in answer) return { failure: answer };
  const issue = rec(list(answer.json)[0]);
  return issue ? { issue } : { failure: NOT_FOUND };
}

async function readNotes(target: ProjectTarget, number: number, page: number) {
  const endpoint = projectEndpoint(target, `/issues/${number}/notes?sort=asc&order_by=created_at&per_page=${NOTES_PAGE}&page=${page}`);
  return restGet(target, endpoint);
}

export interface DetailOptions {
  remote?: string | null;
  number?: unknown;
  page?: unknown;
}

/** The address of an issue's page, which its notes' own addresses hang from. */
const issueUrl = (target: ProjectTarget, number: number): string => `https://${target.host}/${target.path}/-/issues/${number}`;

function askedOf(number: unknown, page: unknown): { number: number; page: number } | Failure {
  const n = validNumber(number);
  const at = validNumber(page);
  if (!n) return badRequest('Not an issue number');
  return at ? { number: n, page: at } : badRequest('Not a page number');
}

/** What an issue's page is made of: the issue and what hangs from it (first page only), the notes, the account. */
async function readAll(target: ProjectTarget, number: number, page: number) {
  const base = `/issues/${number}`;
  const first = page === 1;
  const [found, notes, viewer, awards, related] = await Promise.all([first ? readIssue(target, number) : null, readNotes(target, number, page), viewerFor(target), first ? awardsOf(target, base) : [], first ? restGet(target, projectEndpoint(target, `${base}/related_merge_requests?per_page=${MAX_RELATED}`)) : null]);
  return {
    issue: found && 'issue' in found ? found.issue : null,
    failure: found && 'failure' in found ? found.failure : null,
    notes,
    viewer,
    awards,
    related: related ? relatedOf(target.host, related) : [],
  };
}

type Read = Awaited<ReturnType<typeof readAll>>;

/** The issue's page as the view takes it: the issue (first page only), and its timeline. */
async function pageOf(target: ProjectTarget, number: number, read: Read, notes: RestOk<unknown>) {
  const { issue: source, viewer, awards, related } = read;
  const items = await timelineOf({ target, base: `/issues/${number}`, url: issueUrl(target, number), viewer, seed: source ? list(source.labels) : [] }, list(notes.json));
  const issue = source && headOf(target, source, viewer, { awards, related });
  return { ok: true as const, number, ...(issue && { issue }), timeline: { items, totalCount: notes.total, nextPage: notes.nextPage } };
}

/**
 * An issue: itself (description, sidebar, what the account may do), and one page of its notes, oldest first.
 * With a `page` after the first only that page of the notes comes.
 */
export async function detail(dir: string, { remote = null, number, page = 1 }: DetailOptions = {}) {
  const asked = askedOf(number, page);
  if ('error' in asked) return asked;
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const read = await readAll(target, asked.number, asked.page);
  if (read.failure) return { ...read.failure, ...summary(target) };
  const { notes } = read;
  if ('error' in notes) return { ...notes, ...summary(target) };
  return { ...(await pageOf(target, asked.number, read, notes)), ...summary(target) };
}
