// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks of projects and folders: their rows, when they are due and
// where they run. projects.ts hands it the database and re-exports what it does.
import crypto from 'crypto';
import path from 'path';
import { normalizeByCli } from '../../shared/src/session-config';
import * as scheduleTiming from '../common/schedule-timing';
import { present } from '../common/present';
import { messageOf as errMessage } from '../common/unknown-values';
import { normalizeScheduleTiming } from './schedule-input';
import { startingPrompt } from './session-control-worktree';
import { createAgentPrompts } from './schedules/agent-prompts';
import { createCheckStore } from './schedules/check-store';
import { agentCliOf, agentColumns, agentFields, keptLimit } from './schedules/agent';
import { normalizeCondition } from './schedules/condition';
import { importScheduleFiles } from './schedules/legacy-import';
import type { ScannedSchedule } from './schedules/legacy-import';
import type { Patch, ScheduleInput, ScheduleRow, SchedulesDb } from './schedules/rows';

export type { ScheduleInput, ScheduleRow, SchedulesDb };

/** What projects.ts shares with this module. */
interface SchedulesContext {
  db: SchedulesDb;
  log: { error?: (...args: unknown[]) => void; info?: (...args: unknown[]) => void };
  isDirectory: (p: string) => boolean;
  isHarnessId: (id: string) => boolean;
  normalizeCli: (cli: unknown) => { cli: string | null; error?: undefined } | { error: string; cli?: undefined };
  notify: () => void;
}

let db: SchedulesDb;
let log: SchedulesContext['log'];
let isDirectory: SchedulesContext['isDirectory'];
let isHarnessId: SchedulesContext['isHarnessId'];
let normalizeCli: SchedulesContext['normalizeCli'];
let notifyRendererProjectsChanged: SchedulesContext['notify'];
let checks: ReturnType<typeof createCheckStore> | null;
let agentPrompts: ReturnType<typeof createAgentPrompts> | null;
let schedulesImported: (names: string[]) => void = () => {};
let conditionSaved: (scheduleId: string) => void = () => {};

/** Who hears of a new or changed condition: the watch, which takes its first look (schedules/watch.ts). */
export function onConditionSaved(listener: (scheduleId: string) => void) {
  conditionSaved = listener;
}

/** Who hears of the tasks that schedule-*.md files brought, which are off (app/schedule-wiring.ts). */
export function onSchedulesImported(listener: (names: string[]) => void) {
  schedulesImported = listener;
}

export function initSchedules(ctx: SchedulesContext) {
  ({ db, log, isDirectory, isHarnessId, normalizeCli, notify: notifyRendererProjectsChanged } = ctx);
  checks = db.database ? createCheckStore(db.database) : null;
  agentPrompts = db.database ? createAgentPrompts(db.database) : null;
}

const orNull = <T>(value: T): T | null => value || null;

/** Settings › Features › Conditions: while off, a task with a condition does not start, and nothing is checked. */
const conditionsOff = () => db.getSetting?.('global')?.scheduleConditions === false;

/** What a row shows of its condition and of the last check. */
function checkFields(scheduleId: string) {
  const saved = checks?.get(scheduleId);
  if (!saved) return { condition: null, lastCheck: null, conditionsOff: false };
  return { ...saved, conditionsOff: !!saved.condition && conditionsOff() };
}

/** A schedule row as the renderer sees it: booleans, nulls, and nothing it cannot use. */
export function scheduleNode(row: ScheduleRow) {
  return {
    id: row.id,
    name: row.name,
    projectId: orNull(row.projectId),
    trackId: orNull(row.trackId),
    cwd: orNull(row.cwd),
    prompt: row.prompt,
    every: row.every,
    atHour: row.atHour ?? null,
    atMinute: row.atMinute ?? null,
    weekday: row.weekday ?? null,
    cron: orNull(row.cron),
    runAt: orNull(row.runAt),
    cli: orNull(row.cli),
    enabled: !!row.enabled,
    catchUp: !!row.catchUp,
    sessionConfig: row.sessionConfig || {},
    sourceFile: orNull(row.sourceFile),
    lastRunAt: orNull(row.lastRunAt),
    lastSessionId: orNull(row.lastSessionId),
    created: row.created,
    ...checkFields(row.id),
    ...agentFields(row, !!agentPrompts?.isAgentWritten(row.id, row.prompt)),
  };
}

// --- Schedules ---
// A saved prompt plus a time. When it fires, the renderer starts an ordinary
// session with the prompt as its first message (initialPrompt) and the
// schedule's id on the launch options, so the session row can show where it
// came from. A row lives in exactly one place: with a projectId it belongs to
// the project view (under trackId, null = General) and runs in the track's
// cwd; without one it is a folder schedule listed on the Sessions tab under
// `cwd`. Timing is fields, not cron, except for rows imported from the old
// schedule-*.md files (every = 'cron'). A one-shot (every = 'once') runs at the
// minute of its `runAt` and never again; moving `runAt` later arms it again.

const SCHEDULE_TIMING_KEYS: Array<keyof ScheduleSpec> = ['every', 'atHour', 'atMinute', 'weekday', 'cron', 'runAt'];

interface ScheduleSpec {
  every?: unknown;
  atHour?: unknown;
  atMinute?: unknown;
  weekday?: unknown;
  cron?: unknown;
  runAt?: unknown;
  projectId?: unknown;
  trackId?: unknown;
  cwd?: unknown;
  name?: unknown;
  prompt?: unknown;
  cli?: unknown;
  sessionConfig?: unknown;
  enabled?: unknown;
  catchUp?: unknown;
  sourceFile?: unknown;
  /** null or '': the task runs as no agent. */
  agentProfileId?: unknown;
  /** Only a task that repeats has one (schedules/condition.ts). */
  condition?: unknown;
}

/** Where a schedule belongs: { projectId, trackId, cwd } or { error }. */
type PlaceResult = { error: string; projectId?: undefined; trackId?: undefined; cwd?: undefined } | { error?: undefined; projectId: string | null; trackId: string | null; cwd: string | null };

const asText: (value: unknown) => string = String; // an id as it was sent

/** A track of this project, or no track at all. */
function ownsTrack(projectId: string, trackId: string | null): boolean {
  return !trackId || db.getTrack(trackId)?.projectId === projectId;
}

function projectPlace(projectId: string, spec: ScheduleSpec): PlaceResult {
  if (!db.getProject(projectId)) return { error: 'Project not found' };
  const trackId = spec.trackId ? asText(spec.trackId) : null;
  if (!ownsTrack(projectId, trackId)) return { error: 'Track not found in that project' };
  return { projectId, trackId, cwd: null };
}

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function normalizeSchedulePlace(spec: ScheduleSpec): PlaceResult {
  if (spec.projectId) return projectPlace(asText(spec.projectId), spec);
  const cwd = trimmed(spec.cwd);
  if (!cwd || !path.isAbsolute(cwd)) return { error: 'A folder schedule needs a folder' };
  if (!isDirectory(cwd)) return { error: `Not a directory: ${cwd}` };
  return { projectId: null, trackId: null, cwd: path.resolve(cwd) };
}

export function listSchedules() {
  return db.listSchedules().map(scheduleNode);
}

function normalizeScheduleConfig(value: unknown): { error: string; config?: undefined } | { config: Record<string, unknown>; error?: undefined } {
  try {
    const config = normalizeByCli(value);
    for (const runtime of Object.keys(config)) {
      if (!isHarnessId(runtime)) return { error: `Unknown CLI: ${runtime}` };
    }
    return { config };
  } catch (err) {
    return { error: errMessage(err) };
  }
}

/** The row a new task starts as, or why it cannot be one. */
function newScheduleRow(spec: ScheduleSpec, name: string): { error: string; row?: undefined } | { row: ScheduleInput; error?: undefined } {
  const prompt = trimmed(spec.prompt);
  if (!prompt) return { error: 'The task needs a prompt' };
  const place = normalizeSchedulePlace(spec);
  if (place.error !== undefined) return { error: place.error };
  const timing = normalizeScheduleTiming(spec);
  if (timing.error !== undefined) return { error: timing.error };
  const cli = normalizeCli(spec.cli);
  if (cli.error !== undefined) return { error: cli.error };
  const config = normalizeScheduleConfig(spec.sessionConfig === undefined ? {} : spec.sessionConfig);
  if (config.error !== undefined) return { error: config.error };
  const agent = agentColumns(spec.agentProfileId);
  if (agent.error !== undefined) return { error: agent.error };
  return {
    row: {
      id: crypto.randomUUID(),
      name,
      ...place,
      prompt,
      ...timing.timing,
      cli: cli.cli,
      sessionConfig: config.config,
      ...agent.columns,
      enabled: spec.enabled !== false,
      catchUp: !!spec.catchUp,
      sourceFile: typeof spec.sourceFile === 'string' ? spec.sourceFile : null,
      created: new Date().toISOString(),
    },
  };
}

export function createSchedule(spec?: ScheduleSpec | null) {
  const name = trimmed(spec?.name);
  if (!spec || !name) return { error: 'Give the task a name' };
  const { row, error } = newScheduleRow(spec, name);
  if (error !== undefined) return { error };
  db.insertSchedule(row);
  saveCondition(row.id, row.every, spec);
  if (row.projectId) db.updateProject(row.projectId, { modified: row.created });
  notifyRendererProjectsChanged();
  return { ok: true, schedule: scheduleNode(present(db.getSchedule(row.id), 'new schedule')) };
}

/** Saves the condition a spec names, and drops it from a one-shot. True when that changed something. */
function saveCondition(scheduleId: string, every: unknown, spec: ScheduleSpec): boolean {
  if (every !== 'once' && spec.condition === undefined) return false;
  const condition = every === 'once' ? null : normalizeCondition(spec.condition);
  if (!checks?.saveCondition(scheduleId, condition)) return false;
  if (condition) conditionSaved(scheduleId);
  return true;
}

/**
 * The user's yes to a start in Bypass by itself, or its end, for the condition they were shown. No spec and no patch
 * of a task carries it: only ipc/schedules.ts calls this.
 */
export function allowScheduleBypass(id: string, condition: unknown, allowed: boolean) {
  if (!checks?.allowBypass(id, normalizeCondition(condition), allowed)) return { error: 'This task has changed meanwhile. Open it again to allow Bypass.' };
  notifyRendererProjectsChanged();
  return { ok: true };
}

/** Puts one part of a patch into `clean`, or answers why it cannot be saved. */
type PatchStep = (clean: Patch, patch: ScheduleSpec, row: ScheduleRow) => string | undefined;

const configStep: PatchStep = (clean, patch) => {
  if (patch.sessionConfig === undefined) return undefined;
  const config = normalizeScheduleConfig(patch.sessionConfig);
  clean.sessionConfig = config.config;
  return config.error;
};

/** A text a task cannot be without: left alone when the patch has none. */
const textStep =
  (key: 'name' | 'prompt', missing: string): PatchStep =>
  (clean, patch) => {
    if (typeof patch[key] !== 'string') return undefined;
    clean[key] = trimmed(patch[key]);
    return clean[key] ? undefined : missing;
  };

// A schedule can move between tracks of its project, but never between a
// project and a folder: that is a different row in a different place.
const trackStep: PatchStep = (clean, patch, row) => {
  if (patch.trackId === undefined) return undefined;
  if (!row.projectId) return 'A folder schedule has no track';
  const trackId = patch.trackId ? asText(patch.trackId) : null;
  clean.trackId = trackId;
  return ownsTrack(row.projectId, trackId) ? undefined : 'Track not found in that project';
};

const timingStep: PatchStep = (clean, patch, row) => {
  if (SCHEDULE_TIMING_KEYS.every((k) => patch[k] === undefined)) return undefined;
  const timing = normalizeScheduleTiming(patch, row);
  Object.assign(clean, timing.timing);
  return timing.error;
};

const cliStep: PatchStep = (clean, patch) => {
  if (patch.cli === undefined) return undefined;
  const cli = normalizeCli(patch.cli);
  clean.cli = cli.cli;
  return cli.error;
};

const flagStep: PatchStep = (clean, patch) => {
  if (patch.enabled !== undefined) clean.enabled = !!patch.enabled;
  if (patch.catchUp !== undefined) clean.catchUp = !!patch.catchUp;
  return undefined;
};

/** Saving the agent approves it anew, with the permissions it has today. */
const agentStep: PatchStep = (clean, patch, row) => {
  if (patch.agentProfileId === undefined) return undefined;
  const agent = agentColumns(patch.agentProfileId, keptLimit(row, patch));
  Object.assign(clean, agent.columns);
  return agent.error;
};

const PATCH_STEPS: PatchStep[] = [agentStep, configStep, textStep('name', 'Give the task a name'), textStep('prompt', 'The task needs a prompt'), trackStep, timingStep, cliStep, flagStep];

/** The columns a patch changes, or the first reason one of them cannot be saved. */
function cleanSchedulePatch(row: ScheduleRow, patch: ScheduleSpec): { error: string; clean?: undefined } | { clean: Patch; error?: undefined } {
  const clean: Patch = {};
  for (const step of PATCH_STEPS) {
    const error = step(clean, patch, row);
    if (error !== undefined) return { error };
  }
  return { clean };
}

export function updateSchedule(id: string, patch?: ScheduleSpec | null) {
  const row = db.getSchedule(id);
  if (!row) return { error: 'Schedule not found' };
  const { clean, error } = cleanSchedulePatch(row, patch || {});
  if (error !== undefined) return { error };
  const columns = Object.keys(clean).length > 0;
  if (columns) db.updateSchedule(id, clean);
  const condition = saveCondition(id, clean.every ?? row.every, patch || {});
  if (!columns && !condition) return { ok: true, schedule: scheduleNode(row) };
  if (row.projectId) db.updateProject(row.projectId, { modified: new Date().toISOString() });
  notifyRendererProjectsChanged();
  return { ok: true, schedule: scheduleNode(present(db.getSchedule(id), 'updated schedule')) };
}

export function deleteSchedule(id: string) {
  const row = db.getSchedule(id);
  if (!row) return { error: 'Schedule not found' };
  db.deleteSchedule(id);
  if (row.projectId) db.updateProject(row.projectId, { modified: new Date().toISOString() });
  notifyRendererProjectsChanged();
  return { ok: true };
}

/** What says where a task is and whether it is on: of its row, or of what the pages get. */
type PlacedSchedule = Pick<ScheduleRow, 'id' | 'projectId' | 'trackId'> & { enabled: number | boolean };

/** Why the project or the track of a task holds it back, or null. */
function placePausedReason(row: PlacedSchedule, projectId: string) {
  const project = db.getProject(projectId);
  if (!project) return 'project missing';
  if (project.status === 'done') return 'project done';
  if (row.trackId && db.getTrack(row.trackId)?.status === 'done') return 'track done';
  return null;
}

/**
 * Why a schedule is not firing right now, in words, or null when it would.
 * Pausing is derived: a done project or track pauses its schedules and
 * reopening resumes them, with nothing stored. So does turning conditions off,
 * for those that have one.
 */
export function schedulePausedReason(row: PlacedSchedule) {
  if (!row.enabled) return 'off';
  const place = row.projectId ? placePausedReason(row, row.projectId) : null;
  if (place) return place;
  return conditionsOff() && checks?.get(row.id)?.condition ? 'conditions off' : null;
}

/**
 * Everything the renderer needs to start the session for a schedule, resolved
 * now rather than stored: a project schedule runs where its track's sessions
 * start, so moving the track moves it. { schedule, target, runtime } or
 * { error }.
 */
export function resolveScheduleLaunch(id: string) {
  const row = db.getSchedule(id);
  if (!row) return { error: 'Schedule not found' };
  const context = resolveScheduleContext(row);
  if (context.error !== undefined) return context;
  if (!isDirectory(context.target.projectPath)) return { error: `Not a directory: ${context.target.projectPath}` };
  const schedule = scheduleNode(row);
  // A session's words are sent as text, not as a command of the CLI's.
  if (agentPrompts?.isAgentWritten(row.id, row.prompt)) schedule.prompt = startingPrompt(row.prompt);
  return { schedule, ...context };
}

// Shared by the dialog's preview and the actual launch. Defaults are resolved
// from the current track/project folder, never copied into the schedule row.
interface ScheduleTarget {
  projectPath: string;
  projectId: string | null;
  trackId: string | null;
  projectName: string | null;
}

type ContextResult = { error: string; target?: undefined; runtime?: undefined } | { error?: undefined; target: ScheduleTarget; runtime: string };

/** What says where a task runs: of a saved one, or of one still in its dialog. */
export type PlaceRow = Pick<ScheduleRow, 'projectId' | 'trackId' | 'cwd' | 'cli' | 'agentProfileId'>;

function projectContext(row: PlaceRow, projectId: string): ContextResult {
  const project = db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (!ownsTrack(project.id, row.trackId)) return { error: 'Track not found in that project' };
  const track = row.trackId ? db.getTrack(row.trackId) : null;
  const { cwd, cli, id: trackId } = track || { cwd: null, cli: null, id: null };
  const target = { projectPath: cwd || project.defaultCwd || project.root, projectId: project.id, trackId, projectName: project.name };
  return { target, runtime: row.cli || agentCliOf(row.agentProfileId) || cli || 'claude' };
}

export function resolveScheduleContext(row: PlaceRow): ContextResult {
  if (row.projectId) return projectContext(row, row.projectId);
  if (typeof row.cwd !== 'string' || !path.isAbsolute(row.cwd)) return { error: 'A folder schedule needs a folder' };
  return { target: { projectPath: row.cwd, projectId: null, trackId: null, projectName: null }, runtime: row.cli || agentCliOf(row.agentProfileId) || 'claude' };
}

/**
 * The schedules that should fire in the minute containing `now`. `isBusy`
 * says whether a session id is still working (the CLI busy, not merely the
 * terminal open): a schedule whose last run has not finished is skipped
 * rather than doubled up.
 */
export function dueSchedules(now: Date, isBusy: (sessionId: string) => boolean = () => false) {
  const out: string[] = [];
  for (const row of db.listSchedules()) {
    if (schedulePausedReason(row)) continue;
    if (!scheduleTiming.dueThisMinute(row, now)) continue;
    // A one-shot has no other run to double up with: a hand-made run that is still going does not take its only one.
    if (row.every !== 'once' && row.lastSessionId && isBusy(row.lastSessionId)) {
      log.info?.(`[schedule] Skipping ${row.name} — previous run still working`);
      continue;
    }
    out.push(row.id);
  }
  return out;
}

/** Schedules that asked to catch up and were due while the app was closed. */
export function missedSchedules(now: Date, isBusy: (sessionId: string) => boolean = () => false) {
  const out: string[] = [];
  for (const row of db.listSchedules()) {
    if (schedulePausedReason(row)) continue;
    if (!scheduleTiming.missedRun(row, now.getTime())) continue;
    if (row.every !== 'once' && row.lastSessionId && isBusy(row.lastSessionId)) continue;
    out.push(row.id);
  }
  return out;
}

/** Called from open-terminal when the launch options name a schedule. */
export function recordScheduleRun(scheduleId: string | null | undefined, sessionId: string) {
  if (!scheduleId || !db.getSchedule(scheduleId)) return false;
  db.recordScheduleRun(scheduleId, sessionId, new Date().toISOString());
  notifyRendererProjectsChanged();
  return true;
}

/** Import each old schedule-*.md once (schedules/legacy-import.ts); returns how many. */
export function importLegacySchedules(scanned: ScannedSchedule[] | null | undefined) {
  const names: string[] = [];
  const count = importScheduleFiles(
    {
      db,
      log,
      isDirectory,
      imported: (name) => {
        names.push(name);
      },
    },
    scanned,
  );
  if (count) notifyRendererProjectsChanged();
  if (names.length) schedulesImported(names);
  return count;
}
