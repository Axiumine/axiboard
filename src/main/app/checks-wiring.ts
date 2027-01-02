// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks without a model (src/main/checks), put together from what main.ts has: the sessions' rows and states, the
// activity index, the squads' claims and what types into a session's terminal.
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { AgentProfiles } from '../agents/service';
import { runGit } from '../factory/git-run';
import type { IpcMainLike } from '../ipc/handler-types';
import { runAtLowPriority } from '../low-priority';
import type { DbModule } from '../main-types';
import { createBranchCheck } from '../checks/branch-check';
import { registerBranchDiff } from '../checks/branch-diff';
import { registerDiffComments, type RunningForComments } from '../checks/comments-draft';
import { fileConflicts, type RunningSession } from '../checks/conflicts';
import { fileSessions } from '../checks/file-sessions';
import { registerChecks } from '../checks/ipc';
import { sweepRedProofs, type ProofContext } from '../checks/red-proof';
import { foldersOfProject, projectIdOfSession, repositoriesOf, type ProjectDb } from '../checks/repositories';
import { agentExperience, writesOf } from '../checks/write-history';
import { requireGitFolder } from '../projects-git-folders';
import type { SessionState } from '../session-states';
import { askerName } from '../session-title';
import { createSquadStore } from '../squad-store';
import { createDraftInto, type DraftIntoDeps } from './draft-into';
import { liveSessionOf } from './terminal-io';

/** How far back the writes of a session count when it is not known when it started. */
const LATELY_MS = 12 * 60 * 60 * 1000;

export interface ChecksWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  db: ProjectDb & Pick<DbModule, 'DATA_DIR' | 'database'>;
  agents: Pick<AgentProfiles, 'store'>;
  activeSessions: DraftIntoDeps['activeSessions'];
  states: () => SessionState[];
  delivery: DraftIntoDeps['delivery'];
  contextOf: (sessionId: string, cli: string) => Promise<ProofContext>;
  onQuit: (stop: () => void) => void;
  log: { error(...args: unknown[]): void };
}

/** As the side bar names it: one with no transcript yet has the title of its terminal. */
function titleOf({ db, activeSessions }: ChecksWiringDeps, sessionId: string): string {
  return askerName({ meta: db.getMeta(sessionId), row: db.getCachedSessionInfo(sessionId), live: liveSessionOf(activeSessions, sessionId) });
}

function folderOf({ db, states }: ChecksWiringDeps, sessionId: string): string | null {
  const live = states().find((state) => state.sessionId === sessionId);
  if (live?.type === 'terminal') return null;
  return live?.projectPath ?? db.getCachedSessionInfo(sessionId)?.projectPath ?? null;
}

/** A squad whose claims cannot be read claims nothing here: the other sessions are still compared. */
function claimsOf({ log }: ChecksWiringDeps, squads: ReturnType<typeof createSquadStore>, squadId: string): ReturnType<ReturnType<typeof createSquadStore>['claims']> {
  try {
    return squads.claims(squadId);
  } catch (err) {
    log.error(`[checks] the claims of the squad ${squadId} could not be read`, err);
    return [];
  }
}

function running(deps: ChecksWiringDeps, squads: ReturnType<typeof createSquadStore>): RunningSession[] {
  const live = deps.states().filter((state) => !state.exited && state.type === 'cli');
  if (live.length < 2) return [];
  return live.map(({ sessionId, startedAt, projectPath }) => {
    const { squadId, squadName } = deps.db.getMeta(sessionId) ?? {};
    const claims = squadId ? claimsOf(deps, squads, squadId).filter((claim) => claim.by === squadName) : [];
    const since = new Date(startedAt ?? Date.now() - LATELY_MS).toISOString();
    // A relative path is from the folder the session runs in, which the index may not have yet.
    const writes = writesOf(deps.db.database, [sessionId], since, projectPath);
    return { sessionId, title: titleOf(deps, sessionId), claims: claims.map((claim) => claim.path), writes };
  });
}

/** What the index has of a session that runs; a new one is not there yet. */
function indexedOf({ db }: ChecksWiringDeps, sessionId: string, startedAt: number | null | undefined) {
  const row = db.getCachedSessionInfo(sessionId);
  return { cli: row?.runtime ?? 'claude', folder: row?.projectPath ?? null, at: Date.parse(row?.modified ?? '') || (startedAt ?? 0) };
}

/** The sessions that run, for the comments on a diff to go to one. */
function runningForComments(deps: ChecksWiringDeps): RunningForComments[] {
  const live = deps.states().filter((state) => !state.exited);
  return live.map(({ sessionId, type, runtime, projectId, projectPath, busy, subagents, attention, startedAt }) => {
    const { cli, folder, at } = indexedOf(deps, sessionId, startedAt);
    return {
      sessionId,
      title: titleOf(deps, sessionId),
      cli: type === 'terminal' ? type : (runtime ?? cli),
      projectId: projectId ?? projectIdOfSession(deps.db, sessionId),
      folder: projectPath ?? folder,
      isBusy: busy || subagents,
      isWaiting: attention,
      at,
    };
  });
}

function agentOf({ agents }: ChecksWiringDeps, sessionId: string): { id: string; name: string } | null {
  const link = agents.store.links.linkOf(sessionId);
  return link ? { id: link.profileId, name: agents.store.get(link.profileId)?.name ?? link.profileName } : null;
}

export function wireChecks(deps: ChecksWiringDeps): void {
  const { ipcMain, db, activeSessions, delivery, contextOf } = deps;
  const squads = createSquadStore({ dir: path.join(db.DATA_DIR, 'squads') });
  const draft = createDraftInto({ activeSessions, delivery });
  registerDiffComments(ipcMain, { sessions: () => runningForComments(deps), draft, randomId: randomUUID });
  registerBranchDiff(ipcMain, { git: runGit, folderOf: (projectId, repo) => requireGitFolder(projectId, repo).path });
  const stop = registerChecks(ipcMain, {
    check: createBranchCheck(),
    folderOf: (id) => folderOf(deps, id),
    repositoriesOf: (id, folder) => repositoriesOf(folder, foldersOfProject(db, projectIdOfSession(db, id))),
    proof: { git: runGit, run: runAtLowPriority, context: (id) => contextOf(id, deps.db.getCachedSessionInfo(id)?.runtime ?? 'claude') },
    draft,
    fileSessions: (file) =>
      fileSessions(
        {
          db: db.database,
          session: (id) => {
            const row = db.getCachedSessionInfo(id);
            return { title: titleOf(deps, id), cli: row?.runtime ?? 'claude', isThere: row !== null };
          },
          agent: (id) => agentOf(deps, id),
        },
        file,
      ),
    experience: (id) => agentExperience(db.database, id),
    conflicts: () => fileConflicts(running(deps, squads)),
  });
  // The tests of a proof run in a shell of their own, which would outlive the app.
  deps.onQuit(stop);
  void sweepRedProofs(runGit).catch((err: unknown) => deps.log.error('[checks] what the last proof left could not be removed', err));
}
