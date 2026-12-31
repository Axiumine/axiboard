// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The same work given to two agents, each in a worktree of its own, then compared: diff, what to look at and cost.
// Only the user starts one, from a window. "Keep this one" archives the other session; nothing is deleted.

import type Database from 'better-sqlite3';
import type { AgentDuelSide, AgentDuelView } from '../../../common/ipc/agents-review-api';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { isSecretPath, mandatoryEscalations } from '../../../common/factory/escalation';
import { present } from '../../../common/present';
import { fieldsOf, isList, messageOf } from '../../../common/unknown-values';
import { maskSecrets } from '../knowledge-text';
import type { RunGit } from '../../merge-queue/worktree-git';
import { baseOf, changesOf, countsOf, diffOf } from './git';
import type { Duel, DuelRun, QualityStore } from './store';

export interface DuelDeps {
  store: QualityStore;
  db: Database.Database;
  git: RunGit;
  profile: (id: string) => AgentProfile | null;
  /** The repositories of a project's folders; null when there is no such project. */
  repositories: (projectId: string) => string[] | null;
  /** A new worktree on `branch`, and a session of the agent in it with the prompt. */
  startRun: (asked: { projectId: string; root: string; profile: AgentProfile; branch: string; prompt: string }) => Promise<{ sessionId: string; worktreePath: string }>;
  isRunning: (sessionId: string) => boolean;
  archive: (sessionId: string) => void;
  now: () => string;
  newId: () => string;
}

export const PROMPT_MAX = 100_000;
export const TITLE_MAX = 120;
const DIFF_MAX = 120_000;
const SLUG_MAX = 30;

function profilesOf(deps: DuelDeps, profileIds: unknown): AgentProfile[] {
  const ids = isList(profileIds) ? [...new Set(profileIds)] : [];
  const profiles = ids.flatMap((id) => (typeof id === 'string' ? (deps.profile(id) ?? []) : [])).filter(startable);
  if (ids.length !== 2 || profiles.length !== 2) throw new Error('Choose two different agents that can start.');
  return profiles;
}

function repositoryOf(repositories: readonly string[], asked: unknown): string {
  const chosen = asked === undefined ? repositories[0] : repositories.find((one) => one === asked);
  if (!chosen) throw new Error('A try needs a git repository of the project: its two worktrees are made from one.');
  return chosen;
}

function requestOf(deps: DuelDeps, request: unknown) {
  const { projectId, title, prompt, profileIds, folder } = fieldsOf(request);
  const repositories = typeof projectId === 'string' ? deps.repositories(projectId) : null;
  if (typeof projectId !== 'string' || !repositories) throw new Error('There is no such project.');
  const root = repositoryOf(repositories, folder);
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > PROMPT_MAX) throw new Error('There is nothing to do.');
  const named = typeof title === 'string' && title.trim() ? title.trim() : prompt;
  return { projectId, root, prompt, title: named.slice(0, TITLE_MAX), profiles: profilesOf(deps, profileIds) };
}

const startable = ({ status, approved }: AgentProfile): boolean => status === 'active' && approved;

const slugOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .split('-')
    .filter(Boolean)
    .join('-')
    .slice(0, SLUG_MAX) || 'work';

/** The session of the first run. A second that fails leaves the first, which is kept as the try so far. */
export async function startDuel(deps: DuelDeps, request: unknown): Promise<{ sessionId: string }> {
  const { projectId, root, prompt, title, profiles } = requestOf(deps, request);
  const duel: Duel = { id: deps.newId(), projectId, title, kept: null, createdAt: deps.now(), runs: [] };
  let failed = '';
  for (const [slot, profile] of profiles.entries()) {
    const branch = `try/${slugOf(title)}-${duel.id.slice(0, 4)}-${slot === 0 ? 'a' : 'b'}`;
    try {
      const { sessionId, worktreePath } = await deps.startRun({ projectId, root, profile, branch, prompt });
      duel.runs.push({ slot, profileName: profile.name, cli: profile.cli, sessionId, worktreePath, branch });
    } catch (err) {
      failed = `${profile.name} could not start: ${messageOf(err)}`;
      break;
    }
  }
  if (duel.runs.length) deps.store.addDuel(duel);
  if (failed) throw new Error(duel.runs.length ? `${failed} The first session was started, and its worktree stays.` : failed);
  return { sessionId: String(duel.runs[0]?.sessionId) };
}

function costOfSession(db: Database.Database, sessionId: string): { costUsd: number | null; tokens: number } {
  const row = db.prepare<[string], { costUsd: number | null; tokens: number }>('SELECT CASE WHEN COUNT(*) = COUNT(costUsd) THEN SUM(costUsd) END AS costUsd, TOTAL(input + output + cacheRead + cacheWrite) AS tokens FROM activity_usage WHERE sessionId = ?').get(sessionId);
  return present(row, 'the usage of a session');
}

async function sideOf(deps: DuelDeps, run: DuelRun): Promise<AgentDuelSide> {
  const shown = { ...run, running: deps.isRunning(run.sessionId), ...costOfSession(deps.db, run.sessionId) };
  try {
    const base = await baseOf(deps.git, run.worktreePath);
    const changes = await changesOf(deps.git, run.worktreePath, base);
    const risks = mandatoryEscalations(changes, { dependencies: false, scripts: false });
    const diff = maskSecrets(await diffOf(deps.git, run.worktreePath, base, isSecretPath)).slice(0, DIFF_MAX);
    return { ...shown, files: await countsOf(deps.git, run.worktreePath, base), diff, risks };
  } catch (err) {
    return { ...shown, files: [], diff: '', risks: [`Its worktree cannot be read: ${messageOf(err)}`] };
  }
}

export async function duelOf(deps: DuelDeps, sessionId: unknown): Promise<AgentDuelView | null> {
  const duel = typeof sessionId === 'string' ? deps.store.duelOfSession(sessionId) : null;
  if (!duel) return null;
  return { id: duel.id, title: duel.title, kept: duel.kept, sides: await Promise.all(duel.runs.map((run) => sideOf(deps, run))) };
}

export function keepDuel(deps: DuelDeps, duelId: unknown, slot: unknown): void {
  const duel = typeof duelId === 'string' ? deps.store.duel(duelId) : null;
  const kept = duel?.runs.find((run) => run.slot === slot);
  if (!duel || !kept) throw new Error('There is no such try.');
  deps.store.keep(duel.id, kept.slot);
  for (const run of duel.runs) if (run.slot !== kept.slot) deps.archive(run.sessionId);
}
