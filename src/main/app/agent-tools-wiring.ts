// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agent profiles add to the sessions' tools, put together with the app: the decorators over the control core
// (agents/agent-tools.ts, then agents/agent-own-tools.ts), the questions to an agent (agents/consult.ts), and what the
// starts and the messages of sessions read of the agents.

import { waitTools, withWaitTools } from '../agents/wait-tools';
import { starterIdOf } from '../../../shared/src/session-origin';
import { isWorkCli, providerLabel, type WorkCli } from '../../../shared/src/settings-work';
import { briefOf } from '../agents/agent-brief';
import { withAgentHeader, type Speaker } from '../agents/agent-header';
import { withAgentOwnTools } from '../agents/agent-own-tools';
import { withGoalReports } from '../agents/quality/goal-reports';
import { AgentTools, withAgentTools, type WithMentions } from '../agents/agent-tools';
import { toolLimitOf, type ToolLimitSources } from '../agents/agent-toolsets';
import { AgentUpdates } from '../agents/agent-update-tool';
import type { AgentAsks } from '../agents/asks';
import { agentNamed, calledAgent, offeredByCatalog, slugOfNamed } from '../agents/called-agent';
import { Consultations, type Consultation } from '../agents/consult';
import { isReadOnly } from '../agents/launch-policy';
import type { AgentStartCheck } from '../agents/preflight';
import type { AgentProfiles } from '../agents/service';
import type { DbModule } from '../main-types';
import type { ChangeLog } from '../manage/change-log';
import type { Confirmations } from '../manage/confirmations';
import type { Asker } from '../merge-queue/session-bridge';
import { CliQuestions, type CliQuestionDeps } from '../reasoning/cli-question';
import { Consent } from '../reasoning/consent';
import type { SessionControl } from '../session-control';
import { refuse } from '../session-control-messages';
import type { SessionAgents } from '../session-starts';
import { holdScheduleLimit } from '../schedules/agent-limit';
import { sessionTitle } from '../session-title';
import { runThroughShell } from '../shell-run';
import type { Tool } from '../tool-schema';
import { workboard } from '../workboard/current';
import { withWorkboardTools } from '../workboard/tools';
import type { WorkboardHost } from '../workboard/tools-access';

/** What a closed question to an agent needs of main.ts. */
export type ConsultHost = Pick<CliQuestionDeps, 'contextOf' | 'newOpencodeId' | 'hideSession' | 'tmpDir'>;

type StoreDb = Pick<DbModule, 'database' | 'getMeta' | 'getCachedSessionInfo' | 'getSetting' | 'setSetting'>;

export interface SessionAgentsDeps {
  agents: AgentProfiles;
  db: Pick<StoreDb, 'getMeta'>;
  preflight: Pick<AgentStartCheck, 'refusal'>;
  /** The project a session is in now, or null. */
  projectOf: (sessionId: string) => string | null;
}

export interface AgentToolsWiringDeps extends Pick<SessionAgentsDeps, 'agents' | 'projectOf'> {
  consult: ConsultHost;
  db: StoreDb;
  /** The CLI of a session that runs, by its current id. */
  runtimeOf: (sessionId: string) => string | null | undefined;
  confirmations: () => Pick<Confirmations, 'request'>;
  /** What the sessions changed in Axiboard. */
  changes: () => Pick<ChangeLog, 'record' | 'markTargetUndone'>;
  isCliEnabled: (cli: string) => boolean;
  emit: (channel: string, ...args: unknown[]) => void;
  /** Whether there is a window on the computer to ask the user in. */
  log: { error(...args: unknown[]): void };
}

function speakerOf({ agents, db }: Pick<SessionAgentsDeps, 'agents' | 'db'>, sessionId: string): Speaker {
  const link = agents.store.links.linkOf(sessionId);
  const profile = link ? agents.store.get(link.profileId) : null;
  const agent = link ? { name: profile?.name ?? link.profileName, slug: profile?.slug ?? 'deleted' } : null;
  // A session that has no name in a squad yet is its lead from the moment it has one.
  return { session: db.getMeta(sessionId)?.squadName || 'lead', agent };
}

/** The sessions of the caller's own agent in the project the caller is in. */
function pastOf({ agents, projectOf }: SessionAgentsDeps, callerId: string): string[] {
  const link = agents.store.links.linkOf(callerId);
  const projectId = projectOf(callerId);
  return link && projectId ? agents.store.links.idsOf(link.profileId, projectId) : [];
}

/** The sessions of an agent the caller may name: one it may call, or its own. */
function sessionsOfSlug({ agents }: SessionAgentsDeps, callerId: string, name: string): string[] {
  const slug = slugOfNamed(agents, name);
  const all = agents.store.list();
  const own = agents.store.links.linkOf(callerId)?.profileId;
  const profile = all.find((one) => one.slug === slug && one.id === own) ?? agentNamed(all, slug);
  return agents.store.links.idsOf(profile.id);
}

/** A conversation of an agent goes on with its instructions and memory: it is asked as start_session with "agent" is. */
function checkGoOn({ agents }: SessionAgentsDeps, callerId: string, sessionId: string): void {
  const { links } = agents.store;
  const profileId = links.linkOf(sessionId)?.profileId;
  if (!profileId || profileId === links.linkOf(callerId)?.profileId) return;
  const profile = agents.store.get(profileId);
  if (profile && !profile.callable) refuse(`That session is of the agent "${profile.name}", which other sessions may not ask. The user can allow it in its Settings.`);
}

/** What the starts, the messages and the search of sessions read of the agents. */
export function createSessionAgents(deps: SessionAgentsDeps): SessionAgents {
  const { agents, preflight } = deps;
  return {
    named(slug) {
      const { id, cli, name } = calledAgent(agents, slug);
      return { id, cli, name };
    },
    refusal: (profileId, start) => preflight.refusal({ profileId, ...start, bySession: true }),
    checkGoOn(callerId, sessionId) {
      checkGoOn(deps, callerId, sessionId);
    },
    said(from, { agentId, sessionIds = [] }, text) {
      const speaker = speakerOf(deps, from);
      const isAboutAgents = speaker.agent !== null || agentId !== undefined || sessionIds.some((id) => agents.store.links.linkOf(id) !== null);
      return isAboutAgents ? withAgentHeader(speaker, text) : text;
    },
    sessionsOf: (callerId, slug) => sessionsOfSlug(deps, callerId, slug),
    pastOf: (callerId) => pastOf(deps, callerId),
  };
}

const workCli = (cli: string | null | undefined): WorkCli => (cli && isWorkCli(cli) ? cli : 'claude');

/** The agent was used, and what it would remember waits for the user; what could not be kept is returned. It never fails the answer. */
function answered({ agents, log }: AgentToolsWiringDeps, { profile, callerId, projectId }: Consultation, learnt: readonly string[]): readonly string[] {
  // One that was reset while it answered starts with nothing of before.
  if (!agents.isSame(profile)) return learnt;
  agents.noteUse(profile.id);
  // As in a session of its own: what it learns stays in the project of who asked.
  if (projectId === null) return learnt;
  const { knowledge } = agents;
  const from = { profileId: profile.id, projectId, sessionId: callerId };
  return learnt.filter((text) => {
    try {
      knowledge.propose(from, 'memory', () => knowledge.memories.propose(from, { text }));
      return false;
    } catch (err) {
      log.error(`[agents] what ${profile.id} learnt from a question could not be kept`, err);
      return true;
    }
  });
}

/** The question, for the map of the sessions. It never fails the answer. */
function keptAsk({ agents, log }: AgentToolsWiringDeps, asked: Consultation): ReturnType<AgentAsks['add']> {
  const safely = <T>(keep: () => T, otherwise: T): T => {
    try {
      return keep();
    } catch (err) {
      log.error('[agents] a question could not be kept', err);
      return otherwise;
    }
  };
  const ended = safely(
    () => agents.store.asks.add(asked),
    () => undefined,
  );
  return (outcome) => {
    safely(() => {
      ended(outcome);
    }, undefined);
  };
}

function consultationsOf(deps: AgentToolsWiringDeps): Consultations {
  const { consult, db, confirmations, emit, log, agents, isCliEnabled } = deps;
  const questions = new CliQuestions({ ...consult, run: runThroughShell, log });
  // The yes is the one the voice has (reasoning/consent.ts): the user takes it back in one place.
  const consent = new Consent({
    confirmations,
    answers: () => 'click',
    getSetting: (key) => db.getSetting(key),
    setSetting: (key, value) => db.setSetting(key, value),
    changed: (allowed) => emit('voice-thinkers-changed', allowed),
  });
  const mayGoOut = ({ profile, callerId }: Consultation, signal: AbortSignal): Promise<boolean> => {
    const from = db.getMeta(callerId)?.name || db.getMeta(callerId)?.squadName || 'A session';
    return consent.mayAskAgent({ sessionId: callerId, from, agent: profile.name, provider: profile.cli, label: providerLabel(profile.cli), model: profile.model }, signal);
  };
  return new Consultations({
    ask: (question, signal) => questions.ask(question, signal),
    mayGoOut,
    memory: (profileId, projectId) => agents.knowledge.memory(profileId, projectId),
    isCliEnabled,
    answered: (asked, learnt) => answered(deps, asked, learnt),
    asked: (asked) => keptAsk(deps, asked),
  });
}

/** The parts of Axiboard a session may use come from its link, its agent and those that started it. */
function limitsOf({ agents, db }: Pick<AgentToolsWiringDeps, 'agents' | 'db'>): ToolLimitSources {
  const starterOf = (id: string): string | null => starterIdOf(db.getMeta(id)?.launchedBy);
  return {
    linkOf: (id) => agents.store.links.linkOf(id),
    groupsOf: (profileId) => {
      const profile = agents.store.get(profileId);
      return profile ? profile.toolGroups : undefined;
    },
    launchersOf(id) {
      // Each once, even if the links go round in a circle.
      const found = new Set([id]);
      for (let next = starterOf(id); next && !found.has(next); next = starterOf(next)) found.add(next);
      return [...found].slice(1);
    },
  };
}

/** A scheduled task of a limited session keeps its limit (schedules/agent-limit.ts). */
export function holdTaskLimit({ agents, db }: Pick<AgentToolsWiringDeps, 'agents' | 'db'>, scheduleId: string, callerId: string): void {
  const limit = toolLimitOf(callerId, limitsOf({ agents, db }));
  if (limit) holdScheduleLimit(db.database, scheduleId, limit);
}

/** update_agent, with what it asks the user and reads of the session that calls. */
function updatesOf({ agents, db, confirmations }: AgentToolsWiringDeps, control: Pick<SessionControl, 'checkCaller'>): AgentUpdates {
  return new AgentUpdates({
    agents: () => agents,
    confirmations,
    nameOf: (id) => db.getMeta(id)?.name || db.getMeta(id)?.squadName || 'A session',
    agentOf: (id) => agents.store.links.linkOf(id)?.profileId ?? null,
    limitOf: (id) => toolLimitOf(id, limitsOf({ agents, db })),
    gone(id) {
      const caller = control.checkCaller(id);
      return caller.ok ? null : caller.error;
    },
  });
}

const taskAgentIn =
  ({ database }: StoreDb) =>
  (scheduleId: string): string | null =>
    database.prepare<[string], { agentProfileId: string | null }>('SELECT agentProfileId FROM schedules WHERE id = ?').get(scheduleId)?.agentProfileId ?? null;

type Core = SessionControl & { toolsFor(asker: Asker): Promise<Tool[]>; instructionsFor(asker: Asker): Promise<string> };

/** What the Workboard's tools read of the app and of the agent of a session. */
function workboardHostOf({ agents, db, projectOf, confirmations, log }: AgentToolsWiringDeps): WorkboardHost {
  const nameOf = (id: string): string => sessionTitle({ meta: db.getMeta(id), row: db.getCachedSessionInfo(id), live: undefined }) || db.getMeta(id)?.squadName || 'A session';
  const isReadOnlySession = (id: string): boolean => isReadOnly(agents.store.links.linkOf(id)?.choices?.permissions ?? {});
  return { projectOf, nameOf, isReadOnly: isReadOnlySession, confirmations, log };
}

/** The control core with what the agents add to it. It goes over every other set of tools. */
export function withAgents<Control extends Core>(control: Control, deps: AgentToolsWiringDeps): Control & WithMentions {
  const { agents, db, projectOf, runtimeOf, log } = deps;
  const tools = new AgentTools({
    profiles: () => agents.store.list(),
    named: (slug) => calledAgent(agents, slug),
    ready: () => offeredByCatalog(agents),
    squads: () => agents.squads.callable(),
    consult: consultationsOf(deps),
    brief: (profile, projectId) => briefOf(agents, profile, projectId),
    limits: limitsOf(deps),
    updates: updatesOf(deps, control),
    taskAgentOf: taskAgentIn(db),
    speakerOf: (id) => speakerOf(deps, id),
    callerOf: (id) => ({ cli: workCli(runtimeOf(id) ?? db.getCachedSessionInfo(id)?.runtime), projectId: projectOf(id) }),
    log,
  });
  const ownTools = { agents: () => agents, projectOf, log };
  // wait_until and the Workboard's tools go under the agents' tools, so that the limit of an agent's session holds for them.
  workboard.log = {
    record: (change) => {
      deps.changes().record(change);
    },
    reverted: (id) => {
      deps.changes().markTargetUndone('workboard', id);
    },
  };
  const waiting = withWorkboardTools(
    withWaitTools(control, () => waitTools.deps),
    workboardHostOf(deps),
  );
  return withGoalReports(withAgentOwnTools(withAgentTools(waiting, tools), ownTools));
}
