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

export interface ScheduleRow {
  id: string;
  name: string;
  projectId: string | null;
  trackId: string | null;
  cwd: string | null;
  prompt: string;
  every: string;
  atHour: number | null;
  atMinute: number | null;
  weekday: number | null;
  cron: string | null;
  runAt: string | null;
  cli: string | null;
  enabled: number;
  catchUp: number;
  sourceFile: string | null;
  lastRunAt: string | null;
  lastSessionId: string | null;
  created: string;
  sessionConfig: Record<string, unknown>;
}

/** What a caller may leave out of a row, or pass as null: every column but the key. */
type Loose<T> = { [K in keyof T]?: T[K] | null };

type ScheduleKey = 'id' | 'name' | 'prompt' | 'every' | 'created';
type ScheduleInput = Pick<ScheduleRow, ScheduleKey> & Loose<Omit<ScheduleRow, ScheduleKey | 'enabled' | 'catchUp' | 'sessionConfig'>>
  & { enabled?: boolean | null; catchUp?: boolean | null; sessionConfig?: unknown };

type Patch = Record<string, unknown>;

/** The db.js methods the scheduled tasks call. */
export interface SchedulesDb {
  getProject(id: string): { id: string; name: string; root: string; status: string; defaultCwd: string | null } | null;
  getTrack(id: string): { id: string; projectId: string; cwd: string | null; cli: string | null; status: string } | null;
  updateProject(id: string, patch: Patch): number;
  listSchedules(): ScheduleRow[];
  getSchedule(id: string): ScheduleRow | null;
  insertSchedule(row: ScheduleInput): void;
  updateSchedule(id: string, patch: Patch): number;
  deleteSchedule(id: string): void;
  getImportedScheduleFiles(): string[];
  importLegacySchedule(row: ScheduleInput): boolean;
  recordScheduleRun(scheduleId: string, sessionId: string, at: string): void;
}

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

export function initSchedules(ctx: SchedulesContext) {
  ({ db, log, isDirectory, isHarnessId, normalizeCli, notify: notifyRendererProjectsChanged } = ctx);
}

/** A schedule row as the renderer sees it: booleans, nulls, and nothing it cannot use. */
export function scheduleNode(row: ScheduleRow) {
  return {
    id: row.id, name: row.name,
    projectId: row.projectId || null, trackId: row.trackId || null, cwd: row.cwd || null,
    prompt: row.prompt,
    every: row.every, atHour: row.atHour ?? null, atMinute: row.atMinute ?? null,
    weekday: row.weekday ?? null, cron: row.cron || null, runAt: row.runAt || null,
    cli: row.cli || null, enabled: !!row.enabled, catchUp: !!row.catchUp,
    sessionConfig: row.sessionConfig || {},
    sourceFile: row.sourceFile || null,
    lastRunAt: row.lastRunAt || null, lastSessionId: row.lastSessionId || null,
    created: row.created,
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
}

/** Where a schedule belongs: { projectId, trackId, cwd } or { error }. */
type PlaceResult =
  | { error: string; projectId?: undefined; trackId?: undefined; cwd?: undefined }
  | { error?: undefined; projectId: string | null; trackId: string | null; cwd: string | null };

const asText: (value: unknown) => string = String; // an id as it was sent
function normalizeSchedulePlace(spec: ScheduleSpec): PlaceResult {
  const projectId = spec.projectId ? asText(spec.projectId) : null;
  if (projectId) {
    const project = db.getProject(projectId);
    if (!project) return { error: 'Project not found' };
    const trackId = spec.trackId ? asText(spec.trackId) : null;
    if (trackId) {
      const track = db.getTrack(trackId);
      if (!track || track.projectId !== projectId) return { error: 'Track not found in that project' };
    }
    return { projectId, trackId, cwd: null };
  }
  const cwd = typeof spec.cwd === 'string' ? spec.cwd.trim() : '';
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
  } catch (err) { return { error: errMessage(err) }; }
}

export function createSchedule(spec?: ScheduleSpec | null) {
  const name = typeof spec?.name === 'string' ? spec.name.trim() : '';
  if (!spec || !name) return { error: 'Give the task a name' };
  const prompt = typeof spec.prompt === 'string' ? spec.prompt.trim() : '';
  if (!prompt) return { error: 'The task needs a prompt' };
  const place = normalizeSchedulePlace(spec);
  if (place.error !== undefined) return { error: place.error };
  const timing = normalizeScheduleTiming(spec);
  if (timing.error !== undefined) return { error: timing.error };
  const cli = normalizeCli(spec.cli);
  if (cli.error !== undefined) return { error: cli.error };
  const config = normalizeScheduleConfig(spec.sessionConfig === undefined ? {} : spec.sessionConfig);
  if (config.error !== undefined) return config;
  const row: ScheduleInput = {
    id: crypto.randomUUID(), name, ...place, prompt, ...timing.timing, cli: cli.cli,
    sessionConfig: config.config,
    enabled: spec.enabled !== false, catchUp: !!spec.catchUp,
    sourceFile: typeof spec.sourceFile === 'string' ? spec.sourceFile : null,
    created: new Date().toISOString(),
  };
  db.insertSchedule(row);
  if (row.projectId) db.updateProject(row.projectId, { modified: row.created });
  notifyRendererProjectsChanged();
  return { ok: true, schedule: scheduleNode(present(db.getSchedule(row.id), 'new schedule')) };
}

export function updateSchedule(id: string, patch?: ScheduleSpec | null) {
  const row = db.getSchedule(id);
  if (!row) return { error: 'Schedule not found' };
  const clean: Patch = {};
  if (patch?.sessionConfig !== undefined) {
    const config = normalizeScheduleConfig(patch.sessionConfig);
    if (config.error) return config;
    clean.sessionConfig = config.config;
  }
  if (typeof patch?.name === 'string') {
    const name = patch.name.trim();
    if (!name) return { error: 'Give the task a name' };
    clean.name = name;
  }
  if (typeof patch?.prompt === 'string') {
    const prompt = patch.prompt.trim();
    if (!prompt) return { error: 'The task needs a prompt' };
    clean.prompt = prompt;
  }
  // A schedule can move between tracks of its project, but never between a
  // project and a folder: that is a different row in a different place.
  if (patch?.trackId !== undefined) {
    if (!row.projectId) return { error: 'A folder schedule has no track' };
    const trackId = patch.trackId ? asText(patch.trackId) : null;
    if (trackId) {
      const track = db.getTrack(trackId);
      if (!track || track.projectId !== row.projectId) return { error: 'Track not found in that project' };
    }
    clean.trackId = trackId;
  }
  if (patch && SCHEDULE_TIMING_KEYS.some(k => patch[k] !== undefined)) {
    const timing = normalizeScheduleTiming(patch, row);
    if (timing.error) return { error: timing.error };
    Object.assign(clean, timing.timing);
  }
  if (patch?.cli !== undefined) {
    const cli = normalizeCli(patch.cli);
    if (cli.error) return { error: cli.error };
    clean.cli = cli.cli;
  }
  if (patch?.enabled !== undefined) clean.enabled = !!patch.enabled;
  if (patch?.catchUp !== undefined) clean.catchUp = !!patch.catchUp;
  if (!Object.keys(clean).length) return { ok: true, schedule: scheduleNode(row) };
  db.updateSchedule(id, clean);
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

/**
 * Why a schedule is not firing right now, in words, or null when it would.
 * Pausing is derived: a done project or track pauses its schedules and
 * reopening resumes them, with nothing stored.
 */
export function schedulePausedReason(row: ScheduleRow) {
  if (!row.enabled) return 'off';
  if (!row.projectId) return null;
  const project = db.getProject(row.projectId);
  if (!project) return 'project missing';
  if (project.status === 'done') return 'project done';
  if (row.trackId) {
    const track = db.getTrack(row.trackId);
    if (track && track.status === 'done') return 'track done';
  }
  return null;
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
  return { schedule: scheduleNode(row), ...context };
}

// Shared by the dialog's preview and the actual launch. Defaults are resolved
// from the current track/project folder, never copied into the schedule row.
interface ScheduleTarget {
  projectPath: string;
  projectId: string | null;
  trackId: string | null;
  projectName: string | null;
}

export function resolveScheduleContext(row: ScheduleRow): { error: string; target?: undefined; runtime?: undefined } | { error?: undefined; target: ScheduleTarget; runtime: string } {
  let target: ScheduleTarget;
  let runtime: string | null = row.cli || null;
  if (row.projectId) {
    const project = db.getProject(row.projectId);
    if (!project) return { error: 'Project not found' };
    const track = row.trackId ? db.getTrack(row.trackId) : null;
    if (row.trackId && (!track || track.projectId !== project.id)) return { error: 'Track not found in that project' };
    target = {
      projectPath: track?.cwd || project.defaultCwd || project.root,
      projectId: project.id,
      trackId: track ? track.id : null,
      projectName: project.name,
    };
    if (!runtime && track?.cli) runtime = track.cli;
  } else {
    if (typeof row.cwd !== 'string' || !path.isAbsolute(row.cwd)) return { error: 'A folder schedule needs a folder' };
    target = { projectPath: row.cwd, projectId: null, trackId: null, projectName: null };
  }
  return { target, runtime: runtime || 'claude' };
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

/** Preserve the old runner's options without inheriting new folder defaults. */
function legacyScheduleConfig(cli: Record<string, unknown> = {}) {
  return normalizeByCli({ claude: {
    permissionMode: cli['permission-mode'] === 'default' ? null : cli['permission-mode'] || 'acceptEdits',
    allowedTools: cli['allowed-tools'] || 'Bash,Read,Write,Edit,Glob,Grep,WebFetch,WebSearch',
    appendSystemPrompt: cli['append-system-prompt'] || '',
    addDirs: cli['add-dirs'] || '',
    dangerouslySkipPermissions: false,
    worktree: false, worktreeName: '', chrome: false, mcpEmulation: false,
    preLaunchCmd: '', customArgs: '',
    // The old runner passed --model. Effort did not exist, so it is pinned
    // unset rather than picking up a folder default the old run never had.
    model: cli.model || '',
    effort: '',
    // Budget is deliberately omitted from legacy migration.
  } });
}

/**
 * Import each old file-based schedule once. Each schedule-*.md becomes
 * a folder schedule on the folder it sits in. The file stays the source of
 * truth: the prompt tells the CLI to read it. Returns how many were imported.
 */
interface ScannedSchedule {
  filePath?: string;
  projectPath?: string;
  cli?: Record<string, unknown>;
  cron?: unknown;
  name?: string;
  enabled?: boolean;
}

export function importLegacySchedules(scanned: ScannedSchedule[] | null | undefined) {
  // The old global completion flag could represent an empty or partial scan.
  // Only individual files committed to the import ledger count as finished.
  // Ledger entries outlive deleted schedules so retries cannot resurrect them.
  const existing = new Set(db.getImportedScheduleFiles());
  let count = 0;
  for (const s of scanned || []) {
    if (!s.filePath || existing.has(s.filePath)) continue;
    if (!s.projectPath || !isDirectory(s.projectPath)) continue;
    let config: Record<string, unknown>;
    try {
      config = legacyScheduleConfig(s.cli);
    } catch (err) {
      // An invalid file must not prevent other imports or mark itself complete.
      log.error?.(`[schedule] Failed to import ${s.filePath}: ${errMessage(err)}`);
      continue;
    }
    const preset = scheduleTiming.presetFromCron(s.cron);
    const timing = preset
      ? { every: preset.every, atHour: preset.atHour ?? null, atMinute: preset.atMinute ?? null, weekday: preset.weekday ?? null, cron: null }
      : { every: 'cron', atHour: null, atMinute: null, weekday: null, cron: String(s.cron).trim() };
    const imported = db.importLegacySchedule({
      id: crypto.randomUUID(),
      name: s.name || path.basename(s.filePath, '.md').replace(/^schedule-/, ''),
      projectId: null, trackId: null, cwd: s.projectPath,
      prompt: `Run the scheduled task defined in ${s.filePath}. Read that file and follow its instructions.`,
      ...timing,
      cli: 'claude', sessionConfig: config, enabled: s.enabled !== false, catchUp: false,
      sourceFile: s.filePath,
      created: new Date().toISOString(),
    });
    existing.add(s.filePath);
    if (imported) count++;
  }
  if (count) notifyRendererProjectsChanged();
  return count;
}
