// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the questions that write proposals (learn.ts) are made of, and what they read of the app.

import type { AgentCli, AgentProfile } from '../../../shared/src/agent-profile';
import type { AgentLearnChoice, AgentLearnResult } from '../../common/ipc/agents-learn-api';
import type { CliQuestion } from '../reasoning/cli-question';
import type { AgentKnowledgeHub } from './knowledge';

export interface LearnSession {
  title: string;
  /** null when it is of no project. */
  projectId: string | null;
}

export interface LearnMessage {
  role: string;
  text: string;
}

export interface LearnProject {
  name: string;
  /** Its own folder first, then the attached ones. */
  folders: string[];
}

export interface LearnPhase {
  title: string;
  isClosed: boolean;
  items: { text: string; done: boolean }[];
  /** The sessions that worked on it or on its items, the latest last. */
  sessionIds: string[];
}

export interface LearnDeps {
  agents: {
    profile(id: string): AgentProfile | null;
    /** Neither deleted nor reset since it was read. */
    isSame(profile: AgentProfile): boolean;
    create(draft: unknown): AgentProfile;
    /** How many proposals of the agent wait for the user. */
    waiting(id: string): number;
  };
  knowledge(): AgentKnowledgeHub;
  /** null for what has no conversation to read. */
  session(sessionId: string): LearnSession | null;
  /** The words of the user and of the agent: no call of a tool and no result of one. */
  messages(sessionId: string): Promise<LearnMessage[]>;
  project(projectId: string): LearnProject | null;
  /** The session of a project whose account and environment a question about the project runs with. */
  latestSession(projectId: string): string | undefined;
  phase(projectId: string, phaseId: string): LearnPhase | null;
  /** The latest commits of a folder; rejects when it has no history. */
  history(folder: string): Promise<string>;
  /** What the code graph says of a folder; rejects when there is none. */
  graph(projectId: string, folder: string): Promise<string>;
  ask(question: CliQuestion, signal: AbortSignal): Promise<string>;
  /** The account or login a question asked for this session runs with, in words. */
  account(cli: AgentCli, askedFor: string | undefined, projectId: string | null): string;
  defaultCli(): AgentCli;
  isCliEnabled(cli: string): boolean;
  randomId(): string;
  log: { error(...args: unknown[]): void };
}

/** What an answer leaves: what the window shows, and what the user's later choice does with it. */
export interface LearnOutcome {
  result: AgentLearnResult;
  apply?: (choice: AgentLearnChoice) => { profileId: string };
}

/** A question as it is ready to go, and what is done with its answer. */
export interface LearnPlan {
  system: string;
  user: string;
  schema: object;
  cli: AgentCli;
  model: string;
  effort: string;
  askedFor?: string | undefined;
  projectId: string | null;
  masked: number;
  finish(answer: string): LearnOutcome;
}
