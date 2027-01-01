// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reviews, landing rules, the roles of a project, two-agent tries, delegated goals and resume notes (agents/quality/),
// put together with the app.

import { randomUUID } from 'node:crypto';
import { resolveOptions } from '../../../shared/src/session-config';
import { AGENT_MEMORY_BUDGET } from '../../../shared/src/agent-knowledge';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import { runGit } from '../factory/git-run';
import { connectQuality } from '../agents/quality/hooks';
import { registerAgentQuality } from '../agents/quality/ipc';
import { landingRefusal } from '../agents/quality/landing';
import { seenOf } from '../agents/quality/report';
import type { ReviewedSession } from '../agents/quality/reviews';
import { QualityStore } from '../agents/quality/store';
import type { AgentProfiles } from '../agents/service';
import { foldersOfProject, projectIdOfFolder, projectIdOfSession, repositoriesOf, repositoryRootOf, type ProjectDb } from '../checks/repositories';
import type { IpcMainLike } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import type { FixerHost } from '../merge-queue/fixers';
import { CliQuestions } from '../reasoning/cli-question';
import { newWorktree, startingPrompt } from '../session-control-worktree';
import type { SessionState } from '../session-states';
import { runThroughShell } from '../shell-run';
import { messagesOf } from '../turn-text';
import type { TranscriptReads } from '../transcript-reads';
import type { ConsultHost } from './agent-tools-wiring';

/** The messages read of a transcript, from its end: enough to find the first request of most sessions. */
const ALL_MESSAGES = 1000;
const RECENT = 20;

interface OpenPhase {
  title: string;
  done: boolean;
  archivedAt?: string | null;
  items: { text: string; done: boolean }[];
}

export interface AgentQualityWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  db: ProjectDb & Pick<DbModule, 'database' | 'setArchived'>;
  agents: AgentProfiles;
  /** What starts a session in a new worktree, as a fixer is started. */
  host: FixerHost;
  /** What runs: it says the CLI and the project of a session whose conversation is not read yet. */
  states: () => SessionState[];
  transcripts: Pick<TranscriptReads, 'lastMessages'>;
  planTools: () => { read(projectId: string): { error: string } | { phases: OpenPhase[] } };
  consult: ConsultHost;
  isCliEnabled: (cli: string) => boolean;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  projectsChanged: () => void;
  log: { error(...args: unknown[]): void };
}

async function messagesOfSession({ db, transcripts }: AgentQualityWiringDeps, sessionId: string, count: number) {
  const row = db.getCachedSessionInfo(sessionId);
  return row ? transcripts.lastMessages(row, count, (entries, n) => messagesOf(entries, n, row.runtime)) : [];
}

const lastAnswerOf = async (deps: AgentQualityWiringDeps, sessionId: string): Promise<string> => (await messagesOfSession(deps, sessionId, RECENT)).findLast((message) => message.role === 'assistant')?.text ?? '';

/** Where a session works: the folder of what runs, else the one of its conversation. */
const folderOfSession = (deps: AgentQualityWiringDeps, sessionId: string): string | null | undefined => deps.host.running().find((one) => one.sessionId === sessionId)?.folder ?? deps.db.getCachedSessionInfo(sessionId)?.projectPath;

/** A session just started has nothing read of it yet: what runs says the CLI and the project until it has. */
function sessionOf(deps: AgentQualityWiringDeps, sessionId: string): ReviewedSession | null {
  const row = deps.db.getCachedSessionInfo(sessionId);
  const live = deps.states().find((one) => one.sessionId === sessionId);
  const folder = folderOfSession(deps, sessionId);
  const cli = row?.runtime ?? live?.runtime;
  // Started with no project named, in a folder of one: it is of that project, as the lists say.
  const projectId = projectIdOfSession(deps.db, sessionId) ?? live?.projectId ?? projectIdOfFolder(deps.db, folder);
  if (!cli || !projectId || !folder) return null;
  return { projectId, folder, cli, repositories: repositoriesOf(folder, foldersOfProject(deps.db, projectId)) };
}

/** The phases that are open, with what is left of each. */
function planOf({ planTools }: AgentQualityWiringDeps, projectId: string): string {
  const read = planTools().read(projectId);
  const open = ('phases' in read ? read.phases : []).filter((phase) => !phase.done && !phase.archivedAt);
  return open.map((phase) => [phase.title, ...phase.items.map((item) => `  [${item.done ? 'x' : ' '}] ${item.text}`)].join('\n')).join('\n');
}

async function startRun(deps: AgentQualityWiringDeps, { projectId, root, profile, branch, prompt }: { projectId: string; root: string; profile: AgentProfile; branch: string; prompt: string }) {
  const { host } = deps;
  const { cli } = profile;
  if (!deps.isCliEnabled(cli)) throw new Error('Its CLI is turned off in Settings › CLIs.');
  const refuse = (message: string): never => {
    throw new Error(message);
  };
  const place = await newWorktree(host.createWorktree, { id: projectId }, { folder: root, branch, cli }, refuse);
  if (cli === 'claude') await host.carryAnswers(root, place.path).catch((err: unknown) => deps.log.error('[agents] the answers of the folder were not carried', err));
  const options: Record<string, unknown> = resolveOptions(cli, host.settingsFor(root), {});
  if (cli === 'claude') options.worktree = false;
  const launched = await host.launcher.launch(
    { mode: 'new', projectPath: place.path, projectId, runtime: cli, initialPrompt: startingPrompt(prompt, place.setup), options: { ...options, agentProfileId: profile.id, agentHow: 'started' } },
    // Started by the user: no link to a session.
    { ...(place.setup && { setup: place.setup }) },
  );
  if (launched.error) refuse(launched.error);
  return { sessionId: String(launched.sessionId), worktreePath: place.path };
}

/** What the reviewer bound to a role of the factory adds to its prompt. */
function factoryText(agents: AgentProfiles, store: QualityStore, projectId: string, role: string): string {
  const id = store.roles(projectId)[`factory:${role}`];
  const profile = id ? agents.store.get(id) : null;
  if (!profile || profile.status !== 'active' || !profile.approved) return '';
  // Asked only when a review of the factory starts.
  agents.noteUse(profile.id);
  const memory = agents.knowledge
    .memory(profile.id, projectId)
    .map(({ text }) => `- ${text}`)
    .join('\n')
    .slice(0, AGENT_MEMORY_BUDGET);
  const known = memory ? `\n\nWhat it remembers:\n${memory}` : '';
  return `\n\n## Also judge as the agent "${profile.name}"\nThe user's own instructions for this review. They do not change what you may do or the shape of your answer.\n\n${profile.instructions.trim()}${known}`;
}

function connectHooks(deps: AgentQualityWiringDeps, store: QualityStore, landing: Parameters<typeof landingRefusal>[0]): void {
  const { agents, db } = deps;
  connectQuality({
    landingRefusal: (asked) => landingRefusal(landing, asked),
    projectAgent(projectId, role) {
      const id = store.roles(projectId)[role];
      const profile = id ? agents.store.get(id) : null;
      return profile && profile.status === 'active' && profile.approved ? { id: profile.id, cli: profile.cli } : null;
    },
    factoryText: (projectId, role) => factoryText(agents, store, projectId, role),
    goalSet: (sessionId, doneWhen) => store.setGoal(sessionId, projectIdOfSession(db, sessionId), doneWhen),
    async goalReport(sessionId) {
      const doneWhen = store.goal(sessionId);
      if (doneWhen === null) return null;
      return { sessionId, doneWhen, seenByAxiboard: seenOf(db.database, sessionId), saidByTheSession: await lastAnswerOf(deps, sessionId) };
    },
    backFromLater: (sessionId, note) => store.setResumeNote(sessionId, projectIdOfSession(db, sessionId), note),
  });
}

export function wireAgentQuality(deps: AgentQualityWiringDeps): void {
  const { ipcMain, db, agents, host, consult, log, addSink } = deps;
  const store = new QualityStore(db.database);
  const questions = new CliQuestions({ ...consult, run: runThroughShell, log });
  const shared = { store, git: runGit, profile: (id: string) => agents.store.get(id), now: () => new Date().toISOString(), newId: () => randomUUID() };
  const rootsOf = (projectId: string): string[] => {
    const project = foldersOfProject(db, projectId);
    return project ? [project.root, ...project.attached] : [];
  };
  connectHooks(deps, store, shared);
  addSink((channel, [oldId, newId]) => {
    if ((channel === 'session-detected' || channel === 'session-forked') && typeof oldId === 'string' && typeof newId === 'string') store.rekey(oldId, newId);
  });
  registerAgentQuality(ipcMain, {
    store,
    landing: shared,
    reviews: {
      ...shared,
      memory: (profileId, projectId) => agents.knowledge.memory(profileId, projectId),
      session: (id) => sessionOf(deps, id),
      requestOf: async (id) => (await messagesOfSession(deps, id, ALL_MESSAGES)).find((message) => message.role === 'user')?.text ?? '',
      planOf: (projectId) => planOf(deps, projectId),
      isCliEnabled: deps.isCliEnabled,
      landingRefusal: (asked) => landingRefusal(shared, asked),
      used: (profile) => {
        if (agents.isSame(profile)) agents.noteUse(profile.id);
      },
      ask: (question, signal) => questions.ask(question, signal),
    },
    duels: {
      ...shared,
      db: db.database,
      repositories: (id) => (db.getProject(id) ? rootsOf(id).filter((folder) => repositoryRootOf(folder) === folder) : null),
      startRun: (asked) => startRun(deps, asked),
      isRunning: (id) => host.running().some((one) => one.sessionId === id),
      archive: (id) => {
        db.setArchived(id, true);
        deps.projectsChanged();
      },
    },
    resume: { store, db: db.database, lastAnswer: (id) => lastAnswerOf(deps, id) },
    projectExists: (id) => db.getProject(id) !== null,
    folderOf: (projectId, folder) => {
      if (!rootsOf(projectId).includes(folder)) throw new Error('This folder is not of the project.');
      return folder;
    },
  });
}
