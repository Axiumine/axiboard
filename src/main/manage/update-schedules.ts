// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_schedules: a task made, changed, turned on or off, or run now. All but
// turning off start commands, so the user is shown the whole task and says yes,
// and it is done only while the task is still the one shown. No task is
// deleted here: that cannot be undone.

import { narrowed } from '../../common/narrow';
import { slugOf } from '../../../shared/src/agent-profile';
import { fieldsOf } from '../../common/unknown-values';
import type { LimitSettings } from '../launch-limits';
import { normalizeScheduleTiming } from '../schedule-input';
import type { Caller } from '../session-control-read';
import type { ControlLiveState, Project, Track } from '../session-control-types';
import type { SessionAgents } from '../session-starts';
import type { Destination, PlaceArgs } from './destination';
import type { AskUser } from './ask-user';
import type { NewChange } from './change-log';
import { refusedBy } from './channel-answer';
import { nameProblem } from './change-tools';
import { quoted } from './confirm-text';
import type { ManageSources, ScheduleInfo } from './manage-types';
import { createRunSchedule, type RunScheduleDeps } from './run-schedule';
import { createScheduleRules, type Placed, type ScheduleRules, type ScheduleRulesDeps } from './schedule-rules';
import { modelKeys, scheduleDetails, type ShownSchedule } from './schedule-words';

export interface UpdateSchedulesDeps extends Omit<RunScheduleDeps, 'runningSession' | 'settingsFor' | 'refuse'>, Omit<ScheduleRulesDeps, 'app' | 'settingsFor'> {
  app: Pick<ManageSources, 'ask' | 'schedules' | 'markAgentPrompt' | 'holdAgentTask'>;
  projects: ScheduleRulesDeps['projects'] & { listTracks(projectId: string): Track[] };
  runningSession: (id: string) => ControlLiveState | null;
  settingsFor: (folder: string) => LimitSettings & { agentSessions?: boolean };
  destination: (callerId: string, callerFolder: string, args: PlaceArgs) => Destination;
  launchOptions: (cli: Cli, settings: LimitSettings, args: { model?: string; effort?: string }) => Record<string, unknown>;
  askUser: AskUser;
  record: (callerId: string, change: Omit<NewChange, 'sessionId' | 'projectId'>) => number;
  agents?: Pick<SessionAgents, 'named' | 'said'> | undefined;
}

export interface UpdateSchedulesArgs extends PlaceArgs {
  op: 'create' | 'update' | 'enable' | 'disable' | 'run';
  id?: string;
  name?: string;
  prompt?: string;
  every?: string;
  atHour?: number;
  atMinute?: number;
  weekday?: number;
  cli?: 'claude' | 'codex' | 'opencode';
  /** The slug of an agent; '' takes the task's agent away. */
  agent?: string;
  model?: string;
  effort?: string;
}

const TIMING = ['every', 'atHour', 'atMinute', 'weekday'] as const;
const CHANGED = 'The task changed after the user was asked, so nothing was done. Call again to show the user what it is now.';

/** What of a task decides what it does: as it was shown, it must still be when it is done. */
/** A new task runs on the agent's CLI unless the call names one. */
const onCliOf = ({ cli }: AgentChoice, args: UpdateSchedulesArgs): UpdateSchedulesArgs => (cli && !args.cli ? { ...args, cli } : args);

const asShown = ({ schedule, folder, cli }: { schedule: ScheduleInfo; folder: string; cli: string }): string =>
  JSON.stringify([folder, cli, schedule.name, schedule.prompt, schedule.every, schedule.atHour, schedule.atMinute, schedule.weekday, schedule.cron, schedule.runAt, schedule.enabled, schedule.sessionConfig, schedule.condition, schedule.sourceFile, schedule.agentProfileId]);

function given<T extends object>(from: T, keys: readonly (keyof T)[]): Partial<T> {
  const found: Partial<T> = {};
  for (const key of keys) if (from[key] !== undefined) found[key] = from[key];
  return found;
}

type Cli = 'claude' | 'codex' | 'opencode';

/** The agent a call names: its CLI, what is saved and what the user is shown. */
interface AgentChoice {
  cli?: Cli;
  columns: { agentProfileId?: string };
  shown: { agentProfileId?: string; agentName?: string | null };
}
export const isCli = (value: unknown): value is Cli => value === 'claude' || value === 'codex' || value === 'opencode';
const isSaved = (value: unknown): value is ScheduleInfo => typeof fieldsOf(value).id === 'string';

class UpdateSchedules {
  private readonly deps: UpdateSchedulesDeps;
  private readonly rules: ScheduleRules;
  private readonly start: ReturnType<typeof createRunSchedule>;

  constructor(deps: UpdateSchedulesDeps) {
    this.deps = deps;
    this.rules = createScheduleRules(deps);
    this.start = createRunSchedule(deps);
  }

  private plainName(name: string): string {
    const plain = name.trim();
    const problem = plain ? nameProblem(plain) : '"name" must not be blank.';
    return problem ? this.deps.refuse(problem) : plain;
  }

  /** What "agent" says: nothing when it is left out, no agent for ''. */
  private agentOf(slug: string | undefined): AgentChoice {
    if (slug === undefined) return { columns: {}, shown: {} };
    if (slug === '') return { columns: { agentProfileId: '' }, shown: { agentProfileId: '', agentName: null } };
    const { id, cli, name } = (this.deps.agents ?? this.deps.refuse('There are no agents here.')).named(slug);
    // The slug too where the name does not say it: two agents may be named alike.
    const agentName = slugOf(name) === slug ? name : `${name} (${slug})`;
    return { cli, columns: { agentProfileId: id }, shown: { agentProfileId: id, agentName } };
  }

  /** A prompt as it is saved: under Axiboard's line when an agent speaks or is spoken to, as start_session sends it. */
  private saidBy(caller: Caller, agentId: string | undefined, prompt: string): string {
    return this.deps.agents?.said(caller.id, agentId ? { agentId } : {}, prompt) ?? prompt;
  }

  private timingOf(args: UpdateSchedulesArgs, current: ScheduleInfo | null) {
    const { timing, error } = normalizeScheduleTiming(given(args, TIMING), current);
    return timing ?? this.deps.refuse(error);
  }

  /** The model and the effort, checked as start_session checks them. */
  private chosen(cli: string, folder: string, args: UpdateSchedulesArgs): Record<string, unknown> {
    const options = this.deps.launchOptions(narrowed(cli, isCli, 'a CLI'), this.deps.settingsFor(folder), args);
    const named = [args.model, args.effort];
    return Object.fromEntries(modelKeys(cli).flatMap((key, at) => (named[at] === undefined ? [] : [[key, options[key]] as const])));
  }

  private write(caller: Caller, op: string, schedule: Pick<ScheduleInfo, 'id' | 'name'>, { projectId, confirmed }: { projectId: string | null; confirmed: boolean }): number {
    return this.deps.record(caller.id, {
      tool: 'update_schedules',
      op: `${op}_schedule`,
      targetType: 'schedule',
      targetId: schedule.id,
      targetProjectId: projectId,
      before: op === 'disable' ? { enabled: true } : {},
      after: { name: schedule.name, ...(op === 'disable' ? { enabled: false } : {}) },
      confirmed,
    });
  }

  /** Where a new task goes: a task of a folder when one is named, else of the project and track. */
  private placeOfNew(caller: Caller, args: UpdateSchedulesArgs) {
    const { destination, runningSession, refuse } = this.deps;
    const session = runningSession(caller.id) ?? refuse('This session is not open in Axiboard.');
    const named = args.project !== undefined || args.track !== undefined;
    if (args.folder !== undefined && named) refuse('A task with "folder" is a task of that folder: leave out "project" and "track".');
    const found = destination(caller.id, session.projectPath, this.byId(args));
    const project: Project | null | undefined = args.folder === undefined ? found.project : null;
    const cli = args.cli ?? session.runtime ?? 'claude';
    return project ? { projectId: project.id, trackId: found.trackId, cwd: null, cli } : { projectId: null, trackId: null, cwd: found.folder, cli };
  }

  /** "project" and "track" take an id too. */
  private byId({ project, track, folder }: UpdateSchedulesArgs): PlaceArgs {
    const rows = this.deps.projects.listProjects();
    const isProject = rows.some((row) => row.id === project);
    const isTrack = rows.some((row) => this.deps.projects.listTracks(row.id).some((one) => one.id === track));
    const place = { folder, [isProject ? 'projectId' : 'project']: project, [isTrack ? 'trackId' : 'track']: track };
    return Object.fromEntries(Object.entries(place).filter(([, value]) => value !== undefined));
  }

  /** What "create" cannot do without, as it will be saved. */
  private needed({ name, prompt, every }: UpdateSchedulesArgs) {
    const needs = (): never => this.deps.refuse('"create" needs "name", "prompt" and "every".');
    const plain = { name: this.plainName(name ?? needs()), prompt: this.rules.checkPrompt(prompt ?? needs()) };
    return every === undefined ? needs() : plain;
  }

  async create(caller: Caller, args: UpdateSchedulesArgs, signal?: AbortSignal) {
    const { refuse, app } = this.deps;
    const needed = this.needed(args);
    const { name } = needed;
    const timing = this.timingOf(args, null);
    const agent = this.agentOf(args.agent);
    const prompt = this.saidBy(caller, agent.columns.agentProfileId, needed.prompt);
    const where = { ...this.placeOfNew(caller, onCliOf(agent, args)), ...agent.columns };
    const place = this.rules.placed(where);
    const options = this.chosen(place.cli, place.folder, args);
    const sessionConfig = Object.keys(options).length ? { [place.cli]: options } : {};
    const schedule = { name, prompt, ...timing, enabled: true, sessionConfig, ...agent.shown };
    const placedAs = JSON.stringify(place);
    await this.ask(caller, `Create the scheduled task ${quoted(name)}`, { ...place, schedule }, signal);
    if (JSON.stringify(this.rules.placed(where)) !== placedAs) refuse(CHANGED);
    const spec = where.projectId ? { projectId: where.projectId, trackId: where.trackId } : { cwd: where.cwd };
    const made = fieldsOf(await app.ask('create-schedule', { name, prompt, ...given(args, TIMING), cli: place.cli, sessionConfig, ...agent.columns, ...spec }));
    if (typeof made.error === 'string') refuse(made.error);
    const saved = isSaved(made.schedule) ? made.schedule : refuse('Axiboard could not make this task.');
    app.markAgentPrompt(saved.id, saved.prompt);
    app.holdAgentTask(saved.id, caller.id);
    return { scheduleId: saved.id, folder: place.folder, cli: place.cli, changeId: this.write(caller, 'create', saved, { projectId: place.project?.id ?? null, confirmed: true }) };
  }

  private ask(caller: Caller, title: string, { project, folder, cli, schedule }: Placed & { schedule: ShownSchedule['schedule'] }, signal?: AbortSignal) {
    const details = scheduleDetails({ schedule, folder, cli, project: project?.name });
    return this.deps.askUser(caller, { tool: 'update_schedules', title, details }, signal);
  }

  /** Asks about a task that is there; returns it as it is after the yes, when it is still the one shown. */
  private async confirmed(caller: Caller, id: string | undefined, question: { title: string; shown?: ShownSchedule['schedule']; cli?: string }, signal?: AbortSignal) {
    const read = () => {
      const schedule = this.rules.find(caller, id);
      return { schedule, ...this.rules.allowed(schedule) };
    };
    const before = read();
    const { title, shown = before.schedule, cli = before.cli } = question;
    const was = asShown(before);
    await this.ask(caller, `${title} ${quoted(before.schedule.name)}`, { ...before, cli, schedule: shown }, signal);
    return () => {
      const now = read();
      return asShown(now) === was ? now : this.deps.refuse(CHANGED);
    };
  }

  /** The columns update changes, and the task as it would be. */
  /** The new prompt of a task, if any. One sent back as it is stays as it is, and keeps the limit saved with it. */
  private promptPatch(caller: Caller, schedule: ScheduleInfo, args: UpdateSchedulesArgs): { prompt?: string } {
    if (args.prompt === undefined) return {};
    const prompt = this.rules.checkPrompt(args.prompt);
    return { prompt: prompt === schedule.prompt.trim() ? prompt : this.saidBy(caller, this.agentOf(args.agent).columns.agentProfileId ?? schedule.agentProfileId, prompt) };
  }

  private patchOf(caller: Caller, schedule: ScheduleInfo, args: UpdateSchedulesArgs, { cli, folder }: Placed) {
    const agent = this.agentOf(args.agent);
    const timing = this.timingOf(args, schedule);
    const name = args.name === undefined ? {} : { name: this.plainName(args.name) };
    const prompt = this.promptPatch(caller, schedule, args);
    const options = this.chosen(cli, folder, args);
    const config = Object.keys(options).length ? { sessionConfig: { ...schedule.sessionConfig, [cli]: { ...fieldsOf(schedule.sessionConfig[cli]), ...options } } } : {};
    const patch = { ...name, ...prompt, ...given(args, TIMING), ...(args.cli ? { cli: args.cli } : {}), ...config, ...agent.columns };
    if (!Object.keys(patch).length) this.deps.refuse('"update" needs something to change.');
    return { patch, shown: { ...schedule, ...timing, ...name, ...prompt, ...config, ...agent.shown } };
  }

  private keepsPlace({ folder, project, track }: UpdateSchedulesArgs): void {
    if ([folder, project, track].some((one) => one !== undefined)) this.deps.refuse('A task keeps its place: "update" does not take "project", "track" or "folder".');
  }

  async update(caller: Caller, args: UpdateSchedulesArgs, signal?: AbortSignal) {
    this.keepsPlace(args);
    const current = this.rules.find(caller, args.id);
    const { cli: now } = this.rules.allowed(current);
    const agent = this.agentOf(args.agent);
    // A task with no CLI of its own takes the new agent's.
    const place = this.rules.placed({ ...current, ...agent.columns, cli: args.cli ?? (args.agent === undefined ? now : current.cli) });
    const { patch, shown } = this.patchOf(caller, current, args, place);
    const { cli } = place;
    const still = await this.confirmed(caller, args.id, { title: 'Change the scheduled task', shown, cli }, signal);
    const { schedule, project } = still();
    await this.save(schedule.id, patch);
    // A session that writes the prompt or chooses the agent makes the task a session's: the folder's permissions.
    if (patch.prompt !== undefined || args.agent !== undefined) this.deps.app.markAgentPrompt(schedule.id, patch.prompt ?? schedule.prompt);
    this.deps.app.holdAgentTask(schedule.id, caller.id);
    return { scheduleId: schedule.id, changeId: this.write(caller, 'update', { ...schedule, ...patch }, { projectId: project?.id ?? null, confirmed: true }) };
  }

  private async save(id: string, patch: object): Promise<void> {
    const error = await refusedBy(this.deps.app.ask, 'update-schedule', id, patch);
    if (error) this.deps.refuse(error);
  }

  async enable(caller: Caller, { id }: UpdateSchedulesArgs, signal?: AbortSignal) {
    const current = this.rules.find(caller, id);
    if (current.enabled) return { scheduleId: current.id, unchanged: true };
    const shown = { ...current, enabled: true };
    const { schedule, project } = (await this.confirmed(caller, id, { title: 'Turn on the scheduled task', shown }, signal))();
    await this.save(schedule.id, { enabled: true });
    this.deps.app.holdAgentTask(schedule.id, caller.id);
    return { scheduleId: schedule.id, changeId: this.write(caller, 'enable', schedule, { projectId: project?.id ?? null, confirmed: true }) };
  }

  /** Off needs no yes: nothing starts, and the user can turn it on again. */
  async disable(caller: Caller, { id }: UpdateSchedulesArgs) {
    const schedule = this.rules.find(caller, id);
    if (!schedule.enabled) return { scheduleId: schedule.id, unchanged: true };
    await this.save(schedule.id, { enabled: false });
    return { scheduleId: schedule.id, changeId: this.write(caller, 'disable', schedule, { projectId: schedule.projectId, confirmed: false }) };
  }

  async run(caller: Caller, { id }: UpdateSchedulesArgs, signal?: AbortSignal) {
    const still = await this.confirmed(caller, id, { title: 'Run now the scheduled task' }, signal);
    return this.deps.inTurn(async () => {
      const { schedule, ...place } = still();
      const started = await this.start(caller, schedule, place);
      return { scheduleId: schedule.id, ...started, changeId: this.write(caller, 'run', schedule, { projectId: place.project?.id ?? null, confirmed: true }) };
    });
  }
}

export function createUpdateSchedules(deps: UpdateSchedulesDeps) {
  const schedules = new UpdateSchedules(deps);
  return (caller: Caller, args: UpdateSchedulesArgs, signal?: AbortSignal) => schedules[args.op](caller, args, signal);
}
