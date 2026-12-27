// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents did in a project, as the app shows it: the actions (one tool
// call and how it ended), the tokens and what they would cost on the API, the
// signals that say what could be done better, and the reviews of the harness.
// Only what describes an action is kept (the tool, what it was aimed at, how it
// ended, how long it took, how large its answer was), never what a tool answered.
//
// Shared with the phone app (@axiboard/shared): types only.

/** What a project can switch. Everything is on until it is turned off, but `memory`; without the index nothing else has data. */
type ActivityUse = 'index' | 'cost' | 'output' | 'view' | 'review' | 'memory';
/** `output` and `memory` are not sent by an older computer. */
type ActivitySettings = Record<Exclude<ActivityUse, 'output' | 'memory'>, boolean> & { output?: boolean; memory?: boolean };

/** What the computer says of a project's memory.md and of the copies made before its updates (memory-update.ts). */
interface ActivityMemory {
  /** null while there is no memory.md. */
  lines: number | null;
  /** Of the file as it is, or '' without one: a restore is refused when it changed since. */
  hash: string;
  copies: number;
  /** The newest copy that is not the file as it is: what a restore brings back. `at` is ISO. */
  copy: { name: string; at: string; lines: number } | null;
}

/** `open`: no result yet. `stopped`: the user refused it or stopped it. */
type ActionState = 'open' | 'ok' | 'error' | 'stopped';

/** What Claude Code says of a subagent; each part may be unknown. */
interface ActivityAgent {
  type: string | null;
  /** What it was asked to do, with its secrets masked, cut short. */
  task: string | null;
  model: string | null;
}

/** The actions of the subagents of one type. */
interface ActivityAgentCount {
  /** null for those whose type is not known. */
  type: string | null;
  count: number;
  errors: number;
}

interface ActivityAction {
  id: number;
  sessionId: string;
  /** The subagent that did it, or null for the session itself. */
  agent: string | null;
  /** What is known of that subagent. */
  subagent?: ActivityAgent;
  /** The call's id in the transcript. */
  callId: string;
  /** ISO time of the call. */
  at: string;
  /** Named as Claude Code names its tools, whatever the CLI. */
  tool: string;
  /** The command, the file, the pattern, the address...; empty for a tool that has none. */
  target: string;
  state: ActionState;
  /** From the call to its result, the wait for a permission included; null while open. */
  durationMs: number | null;
  /** The characters of what the tool gave back; absent when not known, or not kept. */
  outputChars?: number;
}

/** One of the largest answers, with the name of its session. */
type ActivityLargeOutput = ActivityAction & { title: string };

interface ActivityTokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

interface ActivityUsage extends ActivityTokens {
  model: string;
  responses: number;
  /** At the prices of the API, in US dollars; null when no price of the model is known. */
  costUsd: number | null;
}

interface ActivityTool {
  tool: string;
  count: number;
  errors: number;
  /** The characters given back by the calls whose size is known; absent when none is. */
  outputChars?: number;
}

interface ActivityCommand {
  target: string;
  count: number;
  errors: number;
  sessions: number;
}

/** A week (its Monday, YYYY-MM-DD) of tokens. */
interface ActivityWeek extends ActivityTokens {
  week: string;
  /** Of the answers whose price is known. */
  costUsd: number;
  /** The answers of a model with no known price. */
  unpriced: number;
}

interface ActivityTotals {
  sessions: number;
  actions: number;
  errors: number;
  agents: number;
}

interface ActivitySession {
  sessionId: string;
  title: string;
  /** claude, codex or opencode. */
  cli: string;
  startedAt: string;
  endedAt: string;
  actions: number;
  errors: number;
  agents: number;
  /** Empty when the project does not show costs. */
  usage: ActivityUsage[];
}

type SignalKind = 'repeated-command' | 'failing-tool' | 'retried' | 'throwaway-script' | 'reread-file' | 'large-output';

/** Something the actions say by themselves, with no model: an observation, not a verdict. */
interface ActivitySignal {
  kind: SignalKind;
  /** The command, the tool, the runner of the script or the file. */
  subject: string;
  count: number;
  sessions: number;
  /** For a failing tool, how many of `count` failed. */
  errors: number;
  /** Some of the actions it was seen in, the newest first. */
  actions: number[];
}

/** A review of the harness: a session that read the past ones and proposed todos. */
interface ActivityReview {
  id: string;
  /** The session that did it. */
  sessionId: string;
  at: string;
  /** How many sessions it had to read. */
  sessions: number;
  todos: { id: string; text: string; done: boolean }[];
}

/** How much of the past is still to be read. */
interface ActivityProgress {
  done: number;
  total: number;
}

interface ActivityOverview {
  settings: ActivitySettings;
  /** null when everything there is has been read. */
  progress: ActivityProgress | null;
  totals: ActivityTotals;
  tools: ActivityTool[];
  commands: ActivityCommand[];
  /** Empty, as `weeks`, when the project does not show costs. */
  usage: ActivityUsage[];
  weeks: ActivityWeek[];
  /** The most recent first, 100 at most. */
  sessions: ActivitySession[];
  /** Empty, as `reviews`, when the review is off. */
  signals: ActivitySignal[];
  reviews: ActivityReview[];
  /** Absent, as `outputSignals`, when the project does not keep the size of the answers, and from a computer that cannot. */
  largest?: ActivityLargeOutput[];
  /** The signals of large answers, apart from `signals`; empty when the review is off. */
  outputSignals?: ActivitySignal[];
}

interface ActivitySearch {
  text?: string;
  tool?: string;
  state?: ActionState;
  sessionId?: string;
  /** The subagents of one type; or MAIN_AGENT, or UNTYPED_AGENT (activity-text.ts). */
  agentType?: string;
  /** The actions a signal was counted from. */
  signal?: Pick<ActivitySignal, 'kind' | 'subject'>;
  /** ISO times: from the first, up to the second (not included). */
  since?: string;
  until?: string;
  /** The page after this one: the last action of the page before. */
  after?: number;
  limit?: number;
}

interface ActivityPage {
  /** A session's from its first; everything else the newest first. */
  actions: ActivityAction[];
  more: boolean;
  /**
   * With a first page: the subagents' actions in its sessions and times, by type, whatever else was asked. Empty when no subagent did
   * anything; absent from a computer that cannot search by `agentType`.
   */
  agents?: ActivityAgentCount[];
  /** The titles of their sessions, by id: a search finds sessions the overview does not list. */
  titles?: Record<string, string>;
}

/** What the history of a project can hold, in the order it is written. */
type HistorySection = 'prd' | 'summary' | 'signals' | 'reviews' | 'sessions' | 'prompts' | 'changes' | 'timeline' | 'legend';

interface HistoryRequest {
  sections: HistorySection[];
  since?: string;
  until?: string;
}

export type {
  ActionState,
  ActivityAction,
  ActivityAgent,
  ActivityAgentCount,
  ActivityCommand,
  ActivityLargeOutput,
  ActivityMemory,
  ActivityOverview,
  ActivityPage,
  ActivityProgress,
  ActivityReview,
  ActivitySearch,
  ActivitySession,
  ActivitySettings,
  ActivitySignal,
  ActivityTokens,
  ActivityTool,
  ActivityTotals,
  ActivityUsage,
  ActivityUse,
  ActivityWeek,
  HistoryRequest,
  HistorySection,
  SignalKind,
};
