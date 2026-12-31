// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions that write proposals for the agents (agents/learn.ts), put together from what main.ts has: the
// transcripts, the plan, the folders of a project, its history and graph, and the closed question to a CLI.

import { randomUUID } from 'node:crypto';
import { app } from 'electron';
import type { AgentCli } from '../../../shared/src/agent-profile';
import { workChoice } from '../../../shared/src/settings-work';
import { fieldsOf } from '../../common/unknown-values';
import { AgentLearning } from '../agents/learn';
import { registerAgentLearning } from '../agents/learn-ipc';
import type { LearnDeps, LearnPhase } from '../agents/learn-types';
import type { AgentProfiles } from '../agents/service';
import { run } from '../git-exec';
import type { IpcMainLike } from '../ipc/handler-types';
import { query } from '../knowledge-query';
import type { DbModule } from '../main-types';
import { CliQuestions } from '../reasoning/cli-question';
import { sessionTitle } from '../session-title';
import { runThroughShell } from '../shell-run';
import type { TranscriptReads } from '../transcript-reads';
import { messagesOf } from '../turn-text';
import type { ConsultHost } from './agent-tools-wiring';
import type { SessionHost } from './session-boot-types';

/** The messages read from the end of a transcript; learn-text.ts cuts them to what a question holds. */
const MESSAGES = 300;
const COMMITS = 40;

interface PlanPhaseRead {
  id: string;
  title: string;
  done: boolean;
  archivedAt?: string | null;
  items: { id: string; text: string; done: boolean }[];
}

interface AgentLearnWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  db: Pick<DbModule, 'database' | 'getMeta' | 'getCachedSessionInfo' | 'getProject' | 'getSetting' | 'listProjectFolders' | 'listPlanLinks'>;
  agents: AgentProfiles;
  planTools: () => { read(projectId: string): { ok: boolean; phases?: PlanPhaseRead[] } | { error: string } };
  consult: ConsultHost;
  transcripts: Pick<TranscriptReads, 'lastMessages'>;
  claudeAccounts: { list(): readonly { id: string }[]; has(id: string): boolean; label(id: string): string };
  /** The account chosen for a project, or null. */
  projectAccount: (projectId: string) => string | null;
  /** The account of a session that is open, when it was given one. */
  sessionAccount: (sessionId: string) => string | null | undefined;
  isCliEnabled: (cli: string) => boolean;
  log: { error(...args: unknown[]): void };
}

function chosenAccount({ sessionAccount, projectAccount }: AgentLearnWiringDeps, askedFor: string | undefined, projectId: string | null): string | null {
  if (!askedFor) return null;
  return sessionAccount(askedFor) ?? (projectId ? projectAccount(projectId) : null);
}

function accountOf(deps: AgentLearnWiringDeps, cli: AgentCli, askedFor: string | undefined, projectId: string | null): string {
  if (cli === 'codex') return 'your Codex login';
  if (cli === 'opencode') return 'your OpenCode login';
  const { claudeAccounts: accounts } = deps;
  const ids = accounts.list().map((account) => account.id);
  // As a question is started (app/cli-run-context.ts): the session's account, else its project's, else the shell's.
  const id = ids.length === 1 ? ids[0] : chosenAccount(deps, askedFor, projectId);
  return id && accounts.has(id) ? `the Claude account ${accounts.label(id)}` : 'the Claude account your shell uses';
}

function projectOfSession({ db, agents }: AgentLearnWiringDeps, sessionId: string): string | null {
  return db.getMeta(sessionId)?.projectId ?? agents.store.links.linkOf(sessionId)?.projectId ?? null;
}

function sessionsFor(deps: AgentLearnWiringDeps): Pick<LearnDeps, 'session' | 'messages' | 'latestSession'> {
  const { db, transcripts } = deps;
  return {
    session(sessionId) {
      const row = db.getCachedSessionInfo(sessionId);
      if (!row) return null;
      return { title: sessionTitle({ meta: db.getMeta(sessionId), row, live: undefined }), projectId: projectOfSession(deps, sessionId) };
    },
    async messages(sessionId) {
      const row = db.getCachedSessionInfo(sessionId);
      return row ? transcripts.lastMessages(row, MESSAGES, (entries, count) => messagesOf(entries, count, row.runtime)) : [];
    },
    latestSession: (projectId) => db.listPlanLinks(projectId).findLast((link) => db.getCachedSessionInfo(link.sessionId))?.sessionId,
  };
}

function phaseOf({ db, planTools }: AgentLearnWiringDeps, projectId: string, phaseId: string): LearnPhase | null {
  const read = planTools().read(projectId);
  const phase = 'phases' in read ? read.phases.find((one) => one.id === phaseId) : undefined;
  if (!phase) return null;
  const entries = new Set([phaseId, ...phase.items.map((item) => item.id)]);
  const worked = db.listPlanLinks(projectId).filter((link) => 'entryId' in link && typeof link.entryId === 'string' && entries.has(link.entryId));
  return {
    title: phase.title,
    isClosed: !!phase.archivedAt || phase.done,
    items: phase.items.map(({ text, done }) => ({ text, done })),
    sessionIds: [...new Set(worked.map((link) => link.sessionId))],
  };
}

function projectsFor(deps: AgentLearnWiringDeps): Pick<LearnDeps, 'project' | 'phase' | 'history' | 'graph'> {
  const { db } = deps;
  return {
    project(projectId) {
      const project = db.getProject(projectId);
      return project && { name: project.name, folders: [...new Set([project.root, ...db.listProjectFolders(projectId).map((folder) => folder.path)])] };
    },
    phase: (projectId, phaseId) => phaseOf(deps, projectId, phaseId),
    history: (folder) => run(['log', `--max-count=${COMMITS}`, '--date=short', '--pretty=format:%ad %s'], folder),
    async graph(projectId, folder) {
      const answer = await query(projectId, folder, 'get_architecture', { max_output_tokens: 1500 });
      return typeof answer === 'string' ? answer : JSON.stringify(answer);
    },
  };
}

function defaultCliOf({ db, isCliEnabled }: AgentLearnWiringDeps): AgentCli {
  const { provider } = workChoice('workSessions', fieldsOf(db.getSetting('global')));
  const clis: readonly AgentCli[] = ['claude', 'codex', 'opencode'];
  return clis.find((cli) => cli === provider && isCliEnabled(cli)) ?? clis.find((cli) => isCliEnabled(cli)) ?? 'claude';
}

function depsOf(host: SessionHost, agents: AgentProfiles): AgentLearnWiringDeps {
  const { ipcMain, dbModule, transcripts, claudeAccounts, log, contextOf, newOpencodeId, hideSession, projects, activeSessions, disabledHarnessIds } = host;
  return {
    ...{ ipcMain, db: dbModule, agents, transcripts, claudeAccounts, log },
    consult: { contextOf, newOpencodeId, hideSession, tmpDir: app.getPath('temp') },
    planTools: () => projects.planTools(),
    projectAccount: (id) => projects.claudeAccountOf(id),
    sessionAccount: (id) => activeSessions.get(id)?.claudeAccount,
    isCliEnabled: (cli) => !disabledHarnessIds().has(cli),
  };
}

export function wireAgentLearn(host: SessionHost, agents: AgentProfiles): void {
  const deps = depsOf(host, agents);
  const { ipcMain, consult, isCliEnabled, log } = deps;
  const questions = new CliQuestions({ ...consult, run: runThroughShell, log });
  const learning = new AgentLearning({
    agents: {
      profile: (id) => agents.store.get(id),
      isSame: (profile) => agents.isSame(profile),
      create: (draft) => agents.create(draft),
      waiting: (id) => agents.store.knowledgeCounts().get(id)?.proposals ?? 0,
    },
    knowledge: () => agents.knowledge,
    ...sessionsFor(deps),
    ...projectsFor(deps),
    ask: (question, signal) => questions.ask(question, signal),
    account: (cli, askedFor, projectId) => accountOf(deps, cli, askedFor, projectId),
    defaultCli: () => defaultCliOf(deps),
    isCliEnabled,
    randomId: () => randomUUID(),
    log,
  });
  registerAgentLearning(ipcMain, learning);
}
