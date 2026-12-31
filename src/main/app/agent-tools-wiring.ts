// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agent profiles add to the sessions' tools, put together with the app: the decorators over the control core
// (agents/agent-tools.ts, then agents/agent-own-tools.ts), the questions to an agent (agents/consult.ts), and what the
// starts and the messages of sessions read of the agents.

import { starterIdOf } from '../../../shared/src/session-origin';
import { isWorkCli, providerLabel, type WorkCli } from '../../../shared/src/settings-work';
import { withAgentHeader, type Speaker } from '../agents/agent-header';
import { withAgentOwnTools } from '../agents/agent-own-tools';
import { AgentTools, agentNamed, withAgentTools } from '../agents/agent-tools';
import type { ToolLimitSources } from '../agents/agent-toolsets';
import { Consultations, type Consultation } from '../agents/consult';
import type { AgentStartCheck } from '../agents/preflight';
import type { AgentProfiles } from '../agents/service';
import type { DbModule } from '../main-types';
import type { Confirmations } from '../manage/confirmations';
import type { Asker } from '../merge-queue/session-bridge';
import { CliQuestions, type CliQuestionDeps } from '../reasoning/cli-question';
import { Consent } from '../reasoning/consent';
import type { SessionControl } from '../session-control';
import type { SessionAgents } from '../session-starts';
import { runThroughShell } from '../shell-run';
import type { Tool } from '../tool-schema';

/** What a closed question to an agent needs of main.ts. */
export type ConsultHost = Pick<CliQuestionDeps, 'contextOf' | 'newOpencodeId' | 'hideSession' | 'tmpDir'>;

type StoreDb = Pick<DbModule, 'getMeta' | 'getCachedSessionInfo' | 'getSetting' | 'setSetting'>;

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
  isCliEnabled: (cli: string) => boolean;
  emit: (channel: string, ...args: unknown[]) => void;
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
function sessionsOfSlug({ agents }: SessionAgentsDeps, callerId: string, slug: string): string[] {
  const all = agents.store.list();
  const own = agents.store.links.linkOf(callerId)?.profileId;
  const profile = all.find((one) => one.slug === slug && one.id === own) ?? agentNamed(all, slug);
  return agents.store.links.idsOf(profile.id);
}

/** What the starts, the messages and the search of sessions read of the agents. */
export function createSessionAgents(deps: SessionAgentsDeps): SessionAgents {
  const { agents, preflight } = deps;
  return {
    named(slug) {
      const { id, cli } = agentNamed(agents.store.list(), slug);
      return { id, cli };
    },
    refusal: (profileId, start) => preflight.refusal({ profileId, ...start, bySession: true }),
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

type Core = SessionControl & { toolsFor(asker: Asker): Promise<Tool[]>; instructionsFor(asker: Asker): Promise<string> };

/** The control core with what the agents add to it. It goes over every other set of tools. */
export function withAgents<Control extends Core>(control: Control, deps: AgentToolsWiringDeps): Control {
  const { agents, db, projectOf, runtimeOf, log } = deps;
  const tools = new AgentTools({
    profiles: () => agents.store.list(),
    consult: consultationsOf(deps),
    limits: limitsOf(deps),
    speakerOf: (id) => speakerOf(deps, id),
    callerOf: (id) => ({ cli: workCli(runtimeOf(id) ?? db.getCachedSessionInfo(id)?.runtime), projectId: projectOf(id) }),
    log,
  });
  const ownTools = { agents: () => agents, projectOf, log };
  return withAgentOwnTools(withAgentTools(control, tools), ownTools);
}
