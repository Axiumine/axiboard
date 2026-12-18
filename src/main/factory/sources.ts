// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources.ts — the pieces of work the software factory can take: the open phases and items of a project's plan, its open
// todos, and the GitHub issues that carry the factory label. Every source gives the same WorkItem.
//
// An issue is a text written by anyone, so two things are decided here and nowhere else: whose comments are read (the
// author's and those of users who can write to the repository) and whether the autopilot may start it by itself (the
// person who put the label on can write, or is one of the trusted bots).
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
}

/** Whether a login may write to the repository; answered once per login for one call. */
type CanWrite = (login: string) => Promise<boolean>;

const isOpen = (entry: { done: boolean }): boolean => !entry.done;

/** `> ` before every line of a text. */
function quote(text: string): string {
  return text.replaceAll('\r\n', '\n').split('\n').map((line) => `> ${line}`).join('\n');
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
  return todos
    .filter((todo) => isOpen(todo) && !todo.archivedAt)
    .map((todo) => ({ key: workItemKey('todo', todo.id), source: 'todo', id: todo.id, title: todo.text, body: todo.text, provenance: { trusted: true } }));
}

/** The comments of the issue's author and of users who can write, each quoted; the others are left out. */
async function trustedComments(issue: GhIssue, canWrite: CanWrite): Promise<string[]> {
  const kept: string[] = [];
  for (const comment of issue.comments) {
    const mine = comment.author !== '' && comment.author === issue.author;
    if (mine || (comment.author !== '' && (await canWrite(comment.author)))) kept.push(quoted(comment.author, comment.body));
  }
  return kept;
}

/** Whether who put the label on may start the job by itself. */
async function labelerTrusted(actor: string | null, trustedBots: string[], canWrite: CanWrite): Promise<boolean> {
  if (actor === null) return false;
  return trustedBots.includes(actor) || (await canWrite(actor));
}

/** What reading one project's issues needs: the repository, the settings and the per-call login cache. */
interface IssueContext {
  github: Github;
  repo: string;
  settings: FactorySettings;
  canWrite: CanWrite;
}

async function issueItem(ctx: IssueContext, number: number): Promise<WorkItem | null> {
  const { github, repo, settings, canWrite } = ctx;
  const issue = await github.issue(repo, number);
  if (issue.state !== 'OPEN') return null;
  const actor = await github.labelActor(repo, number, settings.issueLabel);
  const comments = await trustedComments(issue, canWrite);
  const trusted = await labelerTrusted(actor?.login ?? null, settings.trustedBots, canWrite);
  const provenance: WorkItem['provenance'] = { trusted };
  if (issue.author !== '') provenance.author = issue.author;
  if (actor) provenance.labeledBy = actor.login;
  const body = [quoted(issue.author, issue.body), ...comments].join('\n\n');
  return { key: workItemKey('issue', String(number)), source: 'issue', id: String(number), title: issue.title, body, url: issue.url, provenance };
}

/** The issue context of a project, or null when its default folder has no GitHub repository. */
async function issueContext(deps: SourcesDeps, projectId: string): Promise<IssueContext | null> {
  const folder = deps.defaultFolder(projectId);
  const repo = folder === null ? null : await deps.repoOf(folder);
  if (repo === null) return null;
  const answers = new Map<string, Promise<boolean>>();
  const canWrite: CanWrite = (login) => {
    const known = answers.get(login) ?? deps.github.canWrite(repo, login);
    answers.set(login, known);
    return known;
  };
  return { github: deps.github, repo, settings: deps.settings(projectId), canWrite };
}

async function listIssues(deps: SourcesDeps, projectId: string): Promise<WorkItem[]> {
  const ctx = await issueContext(deps, projectId);
  if (ctx === null) return [];
  const work: WorkItem[] = [];
  for (const listed of await ctx.github.listLabeledIssues(ctx.repo, ctx.settings.issueLabel)) {
    const item = await issueItem(ctx, listed.number);
    if (item) work.push(item);
  }
  return work;
}

async function getIssue(deps: SourcesDeps, projectId: string, id: string): Promise<WorkItem | null> {
  const number = Number(id);
  const ctx = Number.isInteger(number) && number > 0 ? await issueContext(deps, projectId) : null;
  return ctx === null ? null : issueItem(ctx, number);
}

function readPlanItems(deps: SourcesDeps, projectId: string, source: 'plan' | 'todo'): WorkItem[] {
  const plan = deps.readPlan(projectId);
  if ('error' in plan) throw new Error(plan.error);
  return source === 'plan' ? planItems(plan.phases) : todoItems(plan.todos);
}

export function createSources(deps: SourcesDeps) {
  async function list(projectId: string, source: FactorySource): Promise<WorkItem[]> {
    return source === 'issue' ? listIssues(deps, projectId) : readPlanItems(deps, projectId, source);
  }

  async function get(projectId: string, key: string): Promise<WorkItem | null> {
    const parsed = parseWorkItemKey(key);
    if (parsed === null) return null;
    if (parsed.source === 'issue') return getIssue(deps, projectId, parsed.id);
    return readPlanItems(deps, projectId, parsed.source).find((item) => item.key === key) ?? null;
  }

  /** The labeled, open issues whose labeler can write or is a trusted bot. */
  async function trustedIssues(projectId: string): Promise<WorkItem[]> {
    return (await listIssues(deps, projectId)).filter((item) => item.provenance.trusted);
  }

  return { list, get, trustedIssues };
}
