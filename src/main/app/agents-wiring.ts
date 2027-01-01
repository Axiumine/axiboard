// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles (agents/), put together from what main.ts has: their store on the app's database, the changes
// the windows ask, and what they read of the sessions that are open. What goes with a deleted project is in
// maintenance/project-data.ts.

import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { AgentCli } from '../../../shared/src/agent-profile';
import { AGENT_CLIS } from '../../../shared/src/agent-profile';
import { workChoice } from '../../../shared/src/settings-work';
import { readChanges } from '../../common/shortcuts/commands';
import { fieldsOf } from '../../common/unknown-values';
import { createAgentContextFiles } from '../agents/agent-files';
import { agentLaunches, type ScheduledAgent } from '../agents/agent-launch';
import { createAgentPrompts } from '../schedules/agent-prompts';
import { onScheduleAgent } from '../schedules/agent';
import { createAgentWatch } from '../agents/agent-watch';
import { AgentCatalog } from '../agents/catalog';
import { registerAgentCatalog } from '../agents/catalog-ipc';
import { registerAgents } from '../agents/ipc';
import { registerAgentContext } from '../agents/ipc-context';
import { registerAgentToolSets } from '../agents/ipc-toolsets';
import { readApproval } from '../agents/launch-policy';
import { registerAgentFacts } from '../agents/facts-ipc';
import { AgentKnowledgeHub } from '../agents/knowledge';
import { registerAgentKnowledge } from '../agents/knowledge-ipc';
import { AgentProfiles } from '../agents/service';
import { SquadStore, type SquadEntry } from '../agents/squads/store';
import { hasSymbol } from '../agents/symbol-check';
import type { OpenSession } from '../agents/figures';
import { AgentStore } from '../agents/store';
import { scanClaudeLocal } from '../claude-local-commands';
import { scanCodexLocal } from '../codex-local-commands';
import type { IpcMainLike } from '../ipc/handler-types';
import { knowledgeFolders } from '../knowledge-folders';
import { query } from '../knowledge-query';
import type { DbModule } from '../main-types';
import type { NotificationCenterLike } from '../notification-center-types';
import { scanOpencodeLocal } from '../opencode-local-commands';
import { sessionTitle } from '../session-title';

/** What is read of a session that is open (main.ts's activeSessions). */
export interface AgentLiveSession {
  exited?: boolean;
  realSessionId?: string | undefined;
  launchedAs?: string | undefined;
  _titleAttention?: boolean;
  _needsAttention?: boolean;
  _cliTitle?: string | null;
}

export interface AgentsWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  db: Pick<DbModule, 'database' | 'getSetting' | 'getMeta' | 'getCachedSessionInfo' | 'getProject' | 'getTrack' | 'listProjectFolders' | 'listProjects'>;
  /** Where the folders of the agents' skills and the files of their context are made. */
  userDataDir: string;
  notifications: Pick<NotificationCenterLike, 'send'>;
  log: { warn(...args: unknown[]): void; error(...args: unknown[]): void };
  activeSessions: ReadonlyMap<string, AgentLiveSession>;
  emit: (channel: string, ...args: unknown[]) => void;
  isCliEnabled: (cli: string) => boolean;
  isClaudeAccount: (id: string) => boolean;
  /** The lists of the scheduled tasks are read again. */
  schedulesChanged: () => void;
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  /** The ready agents; the ones of the app when none is given. */
  catalog?: AgentCatalog;
  /** The squads the app brings; its own when none is given. */
  squads?: readonly SquadEntry[];
}

/** The CLI the user's sessions start with when the settings name one, else the first that is on. */
export function defaultCliOf({ db, isCliEnabled }: Pick<AgentsWiringDeps, 'db' | 'isCliEnabled'>): AgentCli {
  const { provider } = workChoice('workSessions', fieldsOf(db.getSetting('global')));
  const chosen = AGENT_CLIS.find((cli) => cli === provider && isCliEnabled(cli));
  return chosen ?? AGENT_CLIS.find((cli) => isCliEnabled(cli)) ?? 'claude';
}

/** The sessions that run, each by the id its conversation has. */
function openSessions(active: ReadonlyMap<string, AgentLiveSession>): OpenSession[] {
  return [...active].filter(([, session]) => !session.exited).map(([id, session]) => ({ sessionId: session.realSessionId || id, attention: !!(session._titleAttention || session._needsAttention) }));
}

/** The project's own folder and its attached ones. */
function foldersOf(db: AgentsWiringDeps['db'], projectId: string): string[] {
  const project = db.getProject(projectId);
  return project ? [...new Set([project.root, ...db.listProjectFolders(projectId).map((folder) => folder.path)])] : [];
}

const titleOf = ({ db, activeSessions }: AgentsWiringDeps, sessionId: string): string => sessionTitle({ meta: db.getMeta(sessionId), row: db.getCachedSessionInfo(sessionId), live: activeSessions.get(sessionId) });

/** Asked to the code graphs the app keeps (knowledge.ts). */
const hasSymbolInGraphs = (projectId: string, name: string): Promise<boolean | null> => hasSymbol({ folders: (id) => knowledgeFolders(id).map((folder) => folder.path), search: (id, folder, args) => query(id, folder, 'search_graph', args) }, projectId, name).catch(() => null);

/** The memory, the skills and the actions of the agents (agents/knowledge.ts), and what the windows ask of them. */
function createKnowledge(deps: AgentsWiringDeps, agents: AgentProfiles): AgentKnowledgeHub {
  const { db, notifications, userDataDir, log } = deps;
  const knowledge = new AgentKnowledgeHub({
    store: agents.store,
    db: db.database,
    skillsRoot: path.join(userDataDir, 'agent-skills'),
    projectExists: (projectId) => db.getProject(projectId) !== null,
    foldersOf: (projectId) => foldersOf(db, projectId),
    projectIds: () => db.listProjects().map((project) => project.id),
    titleOf: (sessionId) => titleOf(deps, sessionId),
    hasSymbol: hasSymbolInGraphs,
    // What the command catalog finds: its skills are those an agent can copy.
    scan: (folder) => [...scanClaudeLocal({ cwd: folder }), ...scanCodexLocal({ cwd: folder }), ...scanOpencodeLocal({ cwd: folder })],
    shortcutChanges: () => readChanges(db.getSetting('shortcuts')),
    mac: process.platform === 'darwin',
    changed: (profileId) => agents.changed(profileId),
    notify: (sessionId, sent, options) => notifications.send(sessionId, sent, options),
    log,
    now: () => new Date().toISOString(),
    newId: () => randomUUID(),
  });
  registerAgentKnowledge(deps.ipcMain, knowledge);
  registerAgentFacts(deps.ipcMain, knowledge);
  return knowledge;
}

/**
 * What a scheduled task says of the agent it runs as. A prompt that a session wrote makes the task a session's,
 * whatever was approved with it.
 */
function scheduledAgent(db: AgentsWiringDeps['db'], scheduleId: string): ScheduledAgent | null {
  const row = db.database.prepare<[string], { agentProfileId: string | null; agentApproval: string | null; prompt: string; sessionConfig: string | null }>('SELECT agentProfileId, agentApproval, prompt, sessionConfig FROM schedules WHERE id = ?').get(scheduleId);
  if (!row) return null;
  const approval = readApproval(row.agentApproval);
  const isSessions = createAgentPrompts(db.database).isAgentWritten(scheduleId, row.prompt);
  const config = fieldsOf(row.sessionConfig ? (JSON.parse(row.sessionConfig) as unknown) : {});
  return { profileId: row.agentProfileId, approval: approval && isSessions ? { ...approval, by: 'session' } : approval, config };
}

/** Whether a session is still there: open, or with a transcript. */
function sessionExists({ db, activeSessions }: AgentsWiringDeps, sessionId: string): boolean {
  if (activeSessions.has(sessionId) || db.getCachedSessionInfo(sessionId)) return true;
  return [...activeSessions.values()].some((session) => session.realSessionId === sessionId || session.launchedAs === sessionId);
}

/** The agents at the start of their sessions (agents/agent-launch.ts), and what follows those that run. */
function connectLaunches(deps: AgentsWiringDeps, agents: AgentProfiles): void {
  const { db, emit, log, addSink, userDataDir } = deps;
  const files = createAgentContextFiles(() => path.join(userDataDir, 'agent-context'));
  const sweep = (): void => files.sweep((sessionId) => sessionExists(deps, sessionId));
  const { links } = agents.store;
  agentLaunches.connect({
    profile: (id) => agents.store.get(id),
    profiles: () => agents.store.list(),
    links,
    knowledge: () => agents.knowledge,
    files,
    scheduleOf: (scheduleId) => scheduledAgent(db, scheduleId),
    launchedBy: (sessionId) => db.getMeta(sessionId)?.launchedBy ?? null,
    changed: (profileId) => agents.changed(profileId),
    status: (text) => emit('status-update', text, 'done'),
    log,
    now: () => new Date().toISOString(),
  });
  registerAgentContext(deps.ipcMain, { profile: (id) => agents.store.get(id), knowledge: () => agents.knowledge });
  addSink(createAgentWatch({ linkOf: (id) => links.linkOf(id), changed: (profileId) => agents.changed(profileId), sweep, setTimeout, log }));
  try {
    sweep();
  } catch (err) {
    log.error('[agents] the old context files could not be removed', err);
  }
}

export function createAgents(deps: AgentsWiringDeps): AgentProfiles {
  const { db, activeSessions, emit, isCliEnabled, isClaudeAccount, schedulesChanged } = deps;
  const agents = new AgentProfiles({
    store: new AgentStore(db.database),
    catalog: deps.catalog ?? new AgentCatalog(),
    squads: new SquadStore(db.database, deps.squads && { defaults: deps.squads }),
    defaultCli: () => defaultCliOf(deps),
    isCliEnabled,
    isClaudeAccount,
    openSessions: () => openSessions(activeSessions),
    titleOf: (sessionId) => titleOf(deps, sessionId),
    projectExists: (projectId) => db.getProject(projectId) !== null,
    projectOfTrack: (trackId) => db.getTrack(trackId)?.projectId ?? null,
    emit,
    schedulesChanged,
    now: () => new Date().toISOString(),
    newId: () => randomUUID(),
  });
  registerAgents(deps.ipcMain, agents);
  registerAgentCatalog(deps.ipcMain, agents);
  registerAgentToolSets(deps.ipcMain);
  onScheduleAgent((id) => agents.store.get(id));
  agents.knowledge = createKnowledge(deps, agents);
  connectLaunches(deps, agents);
  return agents;
}
