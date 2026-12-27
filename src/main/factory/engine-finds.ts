// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-finds.ts: the work the autopilot finds by itself, when the project asked for it: the checks of the base branch that fail on GitHub
// (`findRedCi`) and the serious Dependabot alerts that have a fix (`findDependabot`). Each becomes a todo that is marked, so it goes the way
// of any other: the same stages, caps and hours. One of each kind at a time, and never twice for the same thing.
import { rulesOf } from '../../../shared/src/factory-rules';
import { mayQueue } from './autopilot';
import type { EngineCtx } from './engine-core';
import { guard } from './engine-core';
import { baseBranchFor } from './engine-folders';
import { addTodos, forgetChecks, foundOf, keepFound } from './engine-todos';

const LOOK_MS = 30 * 60_000;
const NAME_CHARS = 80;
const NAMES_SHOWN = 5;

interface Place {
  projectId: string;
  folder: string;
  repo: string;
}

/** Whether a todo the factory added is still to be done. */
async function isOpen(ctx: EngineCtx, projectId: string, key: string | undefined): Promise<boolean> {
  return key !== undefined && (await ctx.deps.sources.get(projectId, key)) !== null;
}

const short = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, NAME_CHARS);

/** No check at all says nothing, as one that still runs: they have not started yet, or this commit runs none. */
const UNKNOWN: ReadonlySet<string> = new Set(['pending', 'none']);

/** The checks pass again: what they were is forgotten once the todo to repair them is done. */
async function forgetDone(ctx: EngineCtx, projectId: string, key: string | undefined): Promise<void> {
  if (key !== undefined && !(await isOpen(ctx, projectId, key))) forgetChecks(ctx, projectId);
}

/** The checks that fail on the head of the base branch: a todo to repair them. When they pass again and the todo is done, the next failure is a new one. */
async function findRedCi(ctx: EngineCtx, { projectId, folder, repo }: Place): Promise<void> {
  const { gitOps, github, store } = ctx.deps;
  const base = await baseBranchFor(ctx, store.settings(projectId), folder);
  const head = await gitOps.remoteHead(folder, base);
  if (head === null) return;
  const checks = await github.commitChecks(repo, head);
  if (UNKNOWN.has(checks.state)) return;
  const { ci } = foundOf(ctx, projectId);
  if (checks.state === 'pass') return forgetDone(ctx, projectId, ci?.key);
  const failed = checks.failed.slice(0, NAMES_SHOWN).map(({ name, url }) => ({ name: short(name), url }));
  const names = failed.map(({ name }) => name).join(', ');
  if (ci?.names === names || (await isOpen(ctx, projectId, ci?.key))) return;
  const pages = failed
    .map(({ url }) => url)
    .filter((url) => url.startsWith('https://'))
    .join(' ');
  const key = addTodos(ctx, projectId, [`Repair the checks that fail on ${base}: ${names}. They fail at commit ${head.slice(0, 7)}. ${pages}`.trim()], true).join('');
  keepFound(ctx, projectId, { ci: { key, names } });
}

/** The first serious alert that had no todo yet. */
async function findAlert(ctx: EngineCtx, { projectId, repo }: Place): Promise<void> {
  const { alert, alerts } = foundOf(ctx, projectId);
  if (await isOpen(ctx, projectId, alert?.key)) return;
  const next = (await ctx.deps.github.securityAlerts(repo)).find(({ number }) => !alerts.includes(number));
  if (next === undefined) return;
  const key = addTodos(ctx, projectId, [`Raise ${next.name} to ${next.fixedIn} or newer in ${next.manifest}, for the ${next.severity} advisory ${next.advisory}. Change nothing else.`], true).join('');
  keepFound(ctx, projectId, { alert: { key }, alerts: [...alerts, next.number] });
}

/** The project's main folder and its repository on GitHub; null when it has none. */
async function placeOf(ctx: EngineCtx, projectId: string): Promise<Place | null> {
  const folder = ctx.deps.defaultFolder(projectId);
  const repo = folder === null ? null : await ctx.deps.repoOf(folder);
  return folder === null || repo === null ? null : { projectId, folder, repo };
}

/** Looks for work, at most every half hour, when the autopilot may start it. */
async function findWork(ctx: EngineCtx, projectId: string): Promise<void> {
  const rules = rulesOf(ctx.deps.store.settings(projectId));
  const key = `finds\0${projectId}`;
  const now = ctx.deps.now().getTime();
  if (!(rules.findRedCi || rules.findDependabot) || !mayQueue(ctx, projectId) || now - (ctx.reconciled.get(key) ?? 0) < LOOK_MS) return;
  ctx.reconciled.set(key, now);
  const place = await placeOf(ctx, projectId);
  if (place === null) return;
  if (rules.findRedCi) await guard(ctx, `failing checks of ${projectId}`, () => findRedCi(ctx, place));
  if (rules.findDependabot) await guard(ctx, `Dependabot alerts of ${projectId}`, () => findAlert(ctx, place));
}

export { findWork };
