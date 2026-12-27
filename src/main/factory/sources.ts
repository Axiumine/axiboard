// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources.ts — the pieces of work the software factory can take: the open phases and items of a project's plan, its open
// todos, and the GitHub issues that carry the factory label. Every source gives the same WorkItem.
//
// An issue is a text written by anyone, so two things are decided here and nowhere else: whose comments are read (the
// author's and those of users who can write to the repository) and whether the autopilot may start it by itself (the
// person who put the label on can write, or is one of the trusted bots).
//
// The label vouches for the text as it was when it went on, not for what the author writes afterwards. So an issue whose
// body was edited (GraphQL `lastEditedAt`) or whose title was changed (a `renamed` event of the timeline) at or after the
// last `labeled` event is not trusted until it is labeled again, and the author's comments created or edited at or after
// that event are left out. The comments of users who can write are kept: they are as trusted as the label.
//
// Reading an issue costs several gh calls, and the autopilot asks on every tick, so the list of labeled issues of a project
// is kept for a minute (one read at a time), which is how soon a newly labeled issue is seen. What was read of each issue
// (its text, its comments and whether its labeler is trusted) is kept for two minutes, so the list is read again every
// minute for one call and only a new issue costs the rest. `get` of one issue always reads that issue again and replaces
// only its entry in what is kept.
import { parseWorkItemKey, workItemKey } from '../../common/factory/work-item';
import type { FactorySettings, FactorySource, WorkItem } from '../../common/factory/types';
import type { PhaseView, PlanItemView } from '../plan-store';
import type { createGithub } from './github';

type Github = ReturnType<typeof createGithub>;
type PlanRead = { ok: true; phases: PhaseView[]; todos: PlanItemView[] } | { error: string };
type GhIssue = Awaited<ReturnType<Github['issue']>>;

interface SourcesDeps {
  /** projects.planTools().read */
  readPlan(projectId: string): PlanRead;
  github: Github;
  /** owner/repo of the folder's origin, null without a GitHub remote. */
  repoOf(folder: string): Promise<string | null>;
  settings(projectId: string): FactorySettings;
  defaultFolder(projectId: string): string | null;
  /** The clock, in milliseconds; Date.now when none is given. */
  now?: () => number;
}

/** How long the list of labeled issues of a project is kept: a new issue is seen within this time. */
const LIST_TTL_MS = 60_000;
/** How long what was read of one issue (with the trust reads) is kept. */
const ISSUE_TTL_MS = 120_000;

/** An issue as it was read, and when. */
interface ReadIssue {
  item: WorkItem;
  at: number;
}

/** The issues read for a project: when the list was read, for which label and trusted bots, and what each issue gave and when. */
interface IssueCacheEntry {
  at: number;
  /** The label and the trusted bots the issues were read with: `trusted` of each issue stands on them. */
  signature: string;
  issues: ReadIssue[];
}

/** What a kept read stands on: another label, or another list of trusted bots, makes every kept issue wrong. */
const signatureOf = (settings: Pick<FactorySettings, 'issueLabel' | 'trustedBots'>): string => JSON.stringify([settings.issueLabel, settings.trustedBots]);

/** What an earlier read of the project's issues leaves to the next one: the issues that are still fresh, by number. */
type Kept = Map<number, ReadIssue>;

/** Whether a login may write to the repository; answered once per login for one call. */
type CanWrite = (login: string) => Promise<boolean>;

const isOpen = (entry: { done: boolean }): boolean => !entry.done;

/** `> ` before every line of a text. */
function quote(text: string): string {
  return text
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
}

/** A text with who wrote it, quoted, so a stage reads it as data. */
function quoted(login: string, text: string): string {
  return `${login || 'someone'} wrote:\n${quote(text)}`;
}

const bullets = (items: PlanItemView[]): string => items.map((item) => `- ${item.text}`).join('\n');

function planItems(phases: PhaseView[]): WorkItem[] {
  const work: WorkItem[] = [];
  for (const phase of phases.filter((p) => !p.done && p.archivedAt === null)) {
    const open = phase.items.filter(isOpen);
    work.push({ key: workItemKey('plan', phase.id), source: 'plan', id: phase.id, planKind: 'phase', title: phase.title, body: bullets(open), provenance: { trusted: true } });
    for (const item of open) {
      const siblings = open.filter((other) => other.id !== item.id);
      const context = siblings.length > 0 ? `\n\nOther open items of the phase:\n${bullets(siblings)}` : '';
      const body = `Phase: ${phase.title}\n\nThis item:\n- ${item.text}${context}`;
      work.push({ key: workItemKey('plan', item.id), source: 'plan', id: item.id, planKind: 'item', phaseId: phase.id, title: item.text, body, provenance: { trusted: true } });
    }
  }
  return work;
}

function todoItems(todos: PlanItemView[]): WorkItem[] {
  return todos.filter((todo) => isOpen(todo) && !todo.archivedAt).map((todo) => ({ key: workItemKey('todo', todo.id), source: 'todo', id: todo.id, title: todo.text, body: todo.text, provenance: { trusted: true } }));
}

/** Whether `time` is at or after `label`; a time that cannot be read counts as after, so that it is never trusted. */
function notBefore(time: string, label: string): boolean {
  const [at, from] = [Date.parse(time), Date.parse(label)];
  return Number.isNaN(at) || Number.isNaN(from) || at >= from;
}

/** Whether a comment of the issue's author was written, and left alone, before the label went on (always, when there is no label). */
function beforeLabel(comment: GhIssue['comments'][number], labelAt: string | null): boolean {
  if (labelAt === null) return true;
  return !notBefore(comment.createdAt, labelAt) && (comment.editedAt === null || !notBefore(comment.editedAt, labelAt));
}

/** The comments of the issue's author that the label covers and of users who can write, each quoted; the others are left out. */
async function trustedComments(issue: GhIssue, labelAt: string | null, canWrite: CanWrite): Promise<string[]> {
  const kept: string[] = [];
  for (const comment of issue.comments) {
    const mine = comment.author !== '' && comment.author === issue.author && beforeLabel(comment, labelAt);
    if (mine || (comment.author !== '' && (await canWrite(comment.author)))) kept.push(quoted(comment.author, comment.body));
  }
  return kept;
}

/** Whether the title or the body was changed at or after the label went on. */
function changedAfterLabel(issue: GhIssue, actor: NonNullable<Awaited<ReturnType<Github['labelActor']>>>): boolean {
  const { at, renamedAt } = actor;
  return (issue.bodyEditedAt !== null && notBefore(issue.bodyEditedAt, at)) || (renamedAt !== null && notBefore(renamedAt, at));
}

/** Whether who put the label on may start the job by itself. */
async function labelerTrusted(actor: string, trustedBots: string[], canWrite: CanWrite): Promise<boolean> {
  return trustedBots.includes(actor) || (await canWrite(actor));
}

/** What reading one project's issues needs: the repository, the settings and the per-call login cache. */
interface IssueContext {
  github: Github;
  repo: string;
  /** The folder the repository was read from: the issues belong to it, and a job on one works there. */
  folder: string;
  settings: FactorySettings;
  canWrite: CanWrite;
}

async function issueItem(ctx: IssueContext, number: number): Promise<WorkItem | null> {
  const { github, repo, folder, settings, canWrite } = ctx;
  const issue = await github.issue(repo, number);
  if (issue.state !== 'OPEN') return null;
  const actor = await github.labelActor(repo, number, settings.issueLabel);
  const comments = await trustedComments(issue, actor?.at ?? null, canWrite);
  const trusted = actor !== null && !changedAfterLabel(issue, actor) && (await labelerTrusted(actor.login, settings.trustedBots, canWrite));
  const provenance: WorkItem['provenance'] = { trusted };
  if (issue.author !== '') provenance.author = issue.author;
  if (issue.authorAssociation) provenance.authorAssociation = issue.authorAssociation;
  if (actor) provenance.labeledBy = actor.login;
  const body = [quoted(issue.author, issue.body), ...comments].join('\n\n');
  return { key: workItemKey('issue', String(number)), source: 'issue', id: String(number), title: issue.title, body, url: issue.url, folder, provenance };
}

/** The issue context of a project, or null when its default folder has no GitHub repository. */
async function issueContext(deps: SourcesDeps, projectId: string): Promise<IssueContext | null> {
  const folder = deps.defaultFolder(projectId);
  const repo = folder === null ? null : await deps.repoOf(folder);
  if (folder === null || repo === null) return null;
  const answers = new Map<string, Promise<boolean>>();
  const canWrite: CanWrite = (login) => {
    const known = answers.get(login) ?? deps.github.canWrite(repo, login);
    answers.set(login, known);
    return known;
  };
  return { github: deps.github, repo, folder, settings: deps.settings(projectId), canWrite };
}

/** The issues of the earlier read that are younger than ISSUE_TTL_MS, by number (none when the label or the trusted bots changed). */
function freshIssues(hit: IssueCacheEntry | undefined, signature: string, at: number): Kept {
  const kept: Kept = new Map();
  if (hit === undefined || hit.signature !== signature) return kept;
  for (const issue of hit.issues) if (at - issue.at < ISSUE_TTL_MS) kept.set(Number(issue.item.id), issue);
  return kept;
}

/** The list of labeled issues is read; an issue that was read lately keeps what was read, a new one is read in full. */
async function readIssues(deps: SourcesDeps, projectId: string, earlier: Kept, now: () => number): Promise<ReadIssue[]> {
  const ctx = await issueContext(deps, projectId);
  if (ctx === null) return [];
  const work: ReadIssue[] = [];
  for (const listed of await ctx.github.listLabeledIssues(ctx.repo, ctx.settings.issueLabel)) {
    const before = earlier.get(listed.number);
    if (before !== undefined) {
      work.push(before);
      continue;
    }
    const item = await issueItem(ctx, listed.number);
    if (item) work.push({ item, at: now() });
  }
  return work;
}

/** One issue read again. */
async function readIssue(deps: SourcesDeps, projectId: string, id: string): Promise<WorkItem | null> {
  const number = Number(id);
  const ctx = Number.isInteger(number) && number > 0 ? await issueContext(deps, projectId) : null;
  return ctx === null ? null : issueItem(ctx, number);
}

/** An issue read again replaces its entry in what is kept (it is dropped when the issue is no longer open) and starts its age again. */
function keepIssue(hit: IssueCacheEntry, key: string, item: WorkItem | null, at: number): void {
  const entry = item === null ? [] : [{ item, at }];
  hit.issues = hit.issues.flatMap((one) => (one.item.key === key ? entry : [one]));
}

function readPlanItems(deps: SourcesDeps, projectId: string, source: 'plan' | 'todo'): WorkItem[] {
  const plan = deps.readPlan(projectId);
  if ('error' in plan) throw new Error(plan.error);
  return source === 'plan' ? planItems(plan.phases) : todoItems(plan.todos);
}

export function createSources(deps: SourcesDeps) {
  const now = deps.now ?? Date.now;
  const kept = new Map<string, IssueCacheEntry>();
  const reading = new Map<string, Promise<WorkItem[]>>();

  /** The issues of a project: the list kept for a minute, each issue read for two, read once at a time. */
  function listIssues(projectId: string): Promise<WorkItem[]> {
    const signature = signatureOf(deps.settings(projectId));
    const hit = kept.get(projectId);
    if (hit && hit.signature === signature && now() - hit.at < LIST_TTL_MS) return Promise.resolve(hit.issues.map((one) => one.item));
    const slot = `${projectId}\0${signature}`;
    const pending = reading.get(slot);
    if (pending) return pending.then((items) => [...items]);
    const started = readIssues(deps, projectId, freshIssues(hit, signature, now()), now)
      .then((read) => {
        kept.set(projectId, { at: now(), signature, issues: read });
        return read.map((one) => one.item);
      })
      .finally(() => reading.delete(slot));
    reading.set(slot, started);
    return started;
  }

  async function list(projectId: string, source: FactorySource): Promise<WorkItem[]> {
    return source === 'issue' ? listIssues(projectId) : readPlanItems(deps, projectId, source);
  }

  /** An issue is always read again; what is kept changes for that one key only. */
  async function getIssue(projectId: string, key: string, id: string): Promise<WorkItem | null> {
    const item = await readIssue(deps, projectId, id);
    const hit = kept.get(projectId);
    if (hit) keepIssue(hit, key, item, now());
    return item;
  }

  async function get(projectId: string, key: string): Promise<WorkItem | null> {
    const parsed = parseWorkItemKey(key);
    if (parsed === null) return null;
    if (parsed.source === 'issue') return getIssue(projectId, key, parsed.id);
    return readPlanItems(deps, projectId, parsed.source).find((item) => item.key === key) ?? null;
  }

  /** The labeled, open issues whose labeler can write or is a trusted bot. */
  async function trustedIssues(projectId: string): Promise<WorkItem[]> {
    return (await listIssues(projectId)).filter((item) => item.provenance.trusted);
  }

  return { list, get, trustedIssues };
}
