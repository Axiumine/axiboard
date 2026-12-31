// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// schedule_task: a session that starts once, later, at a date and time. It is
// checked as start_session is (the tools on for the folder, the CLI on), and
// what it runs with is decided when it runs: the settings of its folder. The
// number of tasks that wait is kept small, so that a loop cannot fill the
// user's list.
import { isReviewPrompt } from '../activity/scheduled-review';
import { NOT_OPEN, TURNED_OFF } from '../session-control-messages';
import type { SessionAgents } from '../session-starts';
import type { Cli, ControlLiveState, Project } from '../session-control-types';
import type { PlaceArgs } from './destination';
import type { ScheduleStore } from './manage-types';

/** The arguments of schedule_task, checked by readArguments. */
export interface ScheduleArgs {
  name: string;
  prompt: string;
  at: string;
  cli?: Cli;
  projectId?: string;
  project?: string;
  trackId?: string;
  track?: string;
  /** The slug of an agent. */
  agent?: string;
}

export interface ScheduleTaskDeps {
  projects: ScheduleStore;
  refuse: (message: string) => never;
  runningSession: (id: string) => ControlLiveState | null;
  settingsFor: (folder: string) => { agentSessions?: boolean };
  isCliEnabled: (cli: string) => boolean;
  /** Where a new session goes, from what the agent named and where its caller is (session-control.ts). */
  destination: (callerId: string, callerFolder: string, args: PlaceArgs) => { project: Project | null | undefined; trackId: string | null; folder: string };
  checkedPrompt: (prompt: string) => string;
  /** None where there are no agent profiles. */
  agents?: Pick<SessionAgents, 'named' | 'said'> | undefined;
  /** The task's prompt is a session's: it is sent as text when the task starts. A limited session's limit goes with it. */
  written: (scheduleId: string, prompt: string, callerId: string) => void;
}

// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- the words of a refusal to an agent, not a user name or a password
const USER_ONLY = 'Only the user can schedule a review of the harness: they do it from the Activity tab of the project.';

/** How far ahead a task may be, and how many one-time tasks may wait at once. */
export const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
export const MAX_WAITING = 50;

/** The instant of `at`, if it is a date that exists and is not more than a year away. */
function instantOf(text: string, refuse: ScheduleTaskDeps['refuse']): number {
  const at = Date.parse(text);
  if (!Number.isFinite(at)) refuse('"at" is not a date that exists.');
  if (at > Date.now() + MAX_AHEAD_MS) refuse('"at" is more than a year away.');
  return at;
}

/** The prompt as it is saved: under Axiboard's line when an agent speaks or is spoken to, as start_session sends it. */
function saidBy(agents: ScheduleTaskDeps['agents'], callerId: string, agent: { id: string } | null, prompt: string): string {
  return agents?.said(callerId, agent ? { agentId: agent.id } : {}, prompt) ?? prompt;
}

export function createScheduleTask({ projects, refuse, runningSession, settingsFor, isCliEnabled, destination, checkedPrompt, written, agents }: ScheduleTaskDeps) {
  function checkRoom(): void {
    const waiting = projects.listSchedules().filter((task) => task.every === 'once' && task.enabled && !task.lastRunAt);
    if (waiting.length >= MAX_WAITING) refuse(`${MAX_WAITING} one-time tasks are already waiting. Ask the user to delete some.`);
  }

  /** The CLI the task runs: the one named, else the caller's. */
  function cliOf(named: Cli | undefined, session: ControlLiveState): Cli {
    const cli = named ?? session.runtime ?? 'claude';
    if (!isCliEnabled(cli)) refuse(`${cli} is turned off in Axiboard's settings.`);
    return cli;
  }

  /** The agent the task runs as, when one is named. */
  function agentOf(slug: string | undefined) {
    return slug === undefined ? null : (agents ?? refuse('There are no agents here.')).named(slug);
  }

  /** The session that asks, when its folder lets it start sessions. */
  function askingOf(callerId: string): ControlLiveState {
    const session = runningSession(callerId) ?? refuse(NOT_OPEN);
    if (!settingsFor(session.projectPath).agentSessions) refuse(TURNED_OFF);
    return session;
  }

  /** Where the task's session starts: a folder that lets sessions start too. */
  function placeOf(callerId: string, session: ControlLiveState, args: ScheduleArgs) {
    const place = destination(callerId, session.projectPath, args);
    if (!settingsFor(place.folder).agentSessions) refuse(TURNED_OFF);
    return place;
  }

  return function scheduleTask(caller: { id: string }, args: ScheduleArgs) {
    const prompt = checkedPrompt(args.prompt);
    if (isReviewPrompt(prompt)) refuse(USER_ONLY);
    const session = askingOf(caller.id);
    const at = instantOf(args.at, refuse);
    checkRoom();
    const { project, trackId, folder } = placeOf(caller.id, session, args);
    const agent = agentOf(args.agent);
    const cli = cliOf(args.cli ?? agent?.cli, session);
    const place = project ? { projectId: project.id, trackId } : { cwd: folder };
    const said = saidBy(agents, caller.id, agent, prompt);
    // catchUp: a task for a time must not be lost because Axiboard was closed then.
    const made = projects.createSchedule({ name: args.name, prompt: said, every: 'once', runAt: new Date(at).toISOString(), cli, catchUp: true, ...(agent && { agentProfileId: agent.id }), ...place });
    const schedule = made.schedule ?? refuse(made.error ?? 'Axiboard could not schedule this task.');
    written(schedule.id, said, caller.id);
    return { scheduleId: schedule.id, runsAt: schedule.runAt, project: project?.name ?? null, folder, cli };
  };
}
