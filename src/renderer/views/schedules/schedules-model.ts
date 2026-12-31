// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Scheduled tasks in the renderer: the list, the dropdown that lists them, the
// chip on a session row and the launch when main says one is due. Typed twin of
// the former schedules.js (everything but its dialog, which is ScheduleDialog.tsx):
// the same functions, with the same results.
//
// A schedule is a saved prompt plus a time (common/schedule-time.ts). Main
// ticks once a minute and sends 'schedule-due' with everything resolved; the
// session it starts is an ordinary one (launchNewSession) that carries the
// schedule's id so its row can show a clock chip. A schedule lives in one
// place: with a projectId it is listed in the project view under its track,
// without one it is a folder schedule on the Sessions tab, under `cwd`.
//
// Its menus and calendar are schedule-menus.ts. It imports what it calls (loadProjects, PICONS, the
// schedule-time functions, launchNewSession: its owner's chain, which the
// project and session windows wrap).
import type { Schedule, ScheduleLaunch } from '../../../common/ipc/p3-answers';
import { launchNewSession } from '../../app/shell/open-session';
import { loadProjects } from '../../app/shell/projects';
import { optionalApi } from '../../state/optional-api';
import { PICONS } from '../../ui/icons';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { escapeAttr, escapeHtml, formatDate } from '../../ui/utils';
import * as SessionConfig from '../../../../shared/src/session-config';
import { maybe } from '../../../common/maybe';
import { describeNextRun, nextDueAt } from './schedule-time-globals';

export type { Schedule, ScheduleLaunch };

export interface ScheduleTrack {
  id: string;
  name?: string;
  status?: string;
}

/** A project's tree node, as far as the schedules read it. */
export interface ScheduleProject {
  id?: string;
  name?: string;
  status?: string;
  tracks?: ScheduleTrack[];
  schedules?: Schedule[];
  [key: string]: unknown;
}

/** One row of a context menu, as showContextMenu() reads it. */
export interface ScheduleMenuItem {
  head?: string;
  sep?: boolean;
  label?: string;
  icon?: string;
  hint?: string;
  muted?: boolean;
  danger?: boolean;
  submenu?: ScheduleMenuItem[];
  onClick?: () => unknown;
}

/** Where a new schedule goes: { projectId, trackId } or { cwd }. */
export interface SchedulePlace {
  projectId?: string | null;
  trackId?: string | null;
  cwd?: string | null;
}

/** A session row, as far as the chip reads it. */
export interface ScheduledSession {
  scheduleId?: string | null;
  scheduledAt?: string | null;
}

let cachedSchedules: Schedule[] = [];

/**
 * What a schedule's launch calls in the rest of the page (the app shell's launchNewSession chain).
 * A test seam: a test that runs the model outside a page gives its stand-in (test/session-config.test.js).
 */
export const scheduleCalls = {
  launchNewSession: (target: NonNullable<ScheduleLaunch['target']>, options: Record<string, unknown>, behavior: { focus?: boolean }): Promise<unknown> => launchNewSession(target, options, behavior),
};

export async function loadSchedules(): Promise<Schedule[]> {
  try {
    const list = await window.api.listSchedules();
    cachedSchedules = Array.isArray(list) ? (list as Schedule[]) : [];
  } catch {
    cachedSchedules = [];
  }
  return cachedSchedules;
}

export function scheduleById(id: string | null | undefined): Schedule | null {
  return cachedSchedules.find((s) => s.id === id) || null;
}

/** Folder schedules of a Sessions-tab folder. */
export function schedulesForFolder(projectPath: string): Schedule[] {
  return cachedSchedules.filter((s) => !s.projectId && s.cwd === projectPath);
}

/** A project's schedules, from the tree node when it has them, else the cache. */
export function schedulesForProject(project: ScheduleProject | null | undefined): Schedule[] {
  if (Array.isArray(project?.schedules)) return project.schedules;
  return cachedSchedules.filter((s) => s.projectId === project?.id);
}

const trackDone = (schedule: Schedule, project: ScheduleProject | null): boolean => !!schedule.trackId && project?.tracks?.find((t) => t.id === schedule.trackId)?.status === 'done';

/**
 * Why a schedule is not firing, in words, or '' when it is. Mirrors
 * projects.js schedulePausedReason so the dropdown and main agree.
 */
export function schedulePauseLabel(schedule: Schedule, project: ScheduleProject | null = null): string {
  if (!schedule.enabled) return 'off';
  if (project?.status === 'done') return 'paused: project done';
  if (trackDone(schedule, project)) return 'paused: track done';
  return schedule.conditionsOff ? 'paused: conditions are off' : '';
}

export function scheduleNextRunLabel(schedule: Schedule, project: ScheduleProject | null = null): string {
  const paused = schedulePauseLabel(schedule, project);
  if (paused) return paused;
  const now = Date.now();
  const due = nextDueAt(schedule, now);
  return due === null ? noNextRunLabel(schedule) : describeNextRun(due, now);
}

/** Why a schedule has no next run: a one-shot has run ('done') or went by ('missed'); the rest have none ('never'). */
export function noNextRunLabel(schedule: Pick<Schedule, 'every' | 'lastRunAt'>): string {
  if (schedule.every !== 'once') return 'never';
  return schedule.lastRunAt ? 'done' : 'missed';
}

export function scheduleLastRunLabel(schedule: Schedule): string {
  if (!schedule.lastRunAt) return 'never';
  const at = Date.parse(schedule.lastRunAt);
  return Number.isFinite(at) ? formatDate(new Date(at)) : 'never';
}

// --- Launching ---

/** The options a scheduled session starts with: the folder's effective settings, then the schedule's own. */
function scheduledOptions(runtimeId: string, defaults: Parameters<typeof SessionConfig.resolveOptions>[1], schedule: Schedule) {
  return SessionConfig.resolveOptions(runtimeId, defaults, schedule.sessionConfig?.[runtimeId] || {});
}

/** Start the session for a schedule main says is due. Never steals focus. */
export async function launchScheduledSession(launch: ScheduleLaunch | null | undefined, { unattended = false }: { unattended?: boolean } = {}): Promise<void> {
  if (!launch || launch.error || !launch.schedule || !launch.target) return;
  const { schedule, target, runtime } = launch;
  const runtimeId = runtime || 'claude';
  const defaults = await window.api.getEffectiveSettings(target.projectPath);
  const options = scheduledOptions(runtimeId, defaults, schedule);
  options.runtime = runtimeId;
  options.initialPrompt = schedule.prompt;
  options.scheduleId = schedule.id;
  // A schedule that comes due starts with nobody at the screen: no question
  // about trusting attached folders may hold it up.
  if (unattended) options.unattended = true;
  await scheduleCalls.launchNewSession(target, options, { focus: false });
}

export async function runScheduleNow(schedule: Schedule): Promise<void> {
  const launch = await window.api.resolveScheduleLaunch(schedule.id);
  if (launch?.error) {
    alertOnTarget(launch.error);
    return;
  }
  await launchScheduledSession(launch);
}

export async function toggleScheduleEnabled(schedule: Schedule): Promise<void> {
  const result = await window.api.updateSchedule(schedule.id, { enabled: !schedule.enabled });
  if (result?.error) alertOnTarget(result.error);
  else await refreshSchedules();
}

export async function deleteScheduleFlow(schedule: Schedule): Promise<void> {
  if (!confirmOnTarget(`Delete the scheduled task “${schedule.name}”?\n\nSessions it already started are kept.`)) return;
  const result = await window.api.deleteSchedule(schedule.id);
  if (result?.error) alertOnTarget(result.error);
  else await refreshSchedules();
}

/** Reload the list and whatever is showing it. */
export async function refreshSchedules(): Promise<void> {
  await loadSchedules();
  void loadProjects();
}

/** Tint and badge for a clock button, from how many schedules it has. */
export function decorateScheduleButton(btn: HTMLElement, schedules: Schedule[]): void {
  const live = schedules.filter((s) => s.enabled).length;
  btn.classList.toggle('has-schedules', schedules.length > 0);
  btn.classList.toggle('all-off', schedules.length > 0 && live === 0);
  let badge = btn.querySelector('.schedule-count');
  if (schedules.length) {
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'schedule-count';
      btn.appendChild(badge);
    }
    badge.textContent = String(schedules.length);
    btn.title = schedules.length === 1 ? '1 scheduled task' : `${schedules.length} scheduled tasks`;
  } else {
    if (badge) badge.remove();
    btn.title = 'New scheduled task';
  }
}

// --- The chip on a session row ---

/** When the task started the session: the time for the chip, and the date and time for its tooltip; both '' when not known. */
function startedAt(scheduledAt: string | null | undefined): { when: string; said: string } {
  const at = Date.parse(scheduledAt || '');
  if (!Number.isFinite(at)) return { when: '', said: '' };
  return { when: new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }), said: ` at ${new Date(at).toLocaleString()}` };
}

/**
 * "clock Name · 9:00 AM" for a session a schedule started, else ''.
 * `compact` shows the clock alone; the task's name and time stay in the tooltip.
 */
export function scheduleChipHtml(session: ScheduledSession | null | undefined, { compact = false }: { compact?: boolean } = {}): string {
  if (!session?.scheduleId) return '';
  const schedule = scheduleById(session.scheduleId);
  const name = schedule ? schedule.name : 'Scheduled';
  const { when, said } = startedAt(session.scheduledAt);
  const title = `Started by the scheduled task “${name}”${said}`;
  if (compact) return `<span class="pane-tag pane-tag--schedule pane-tag--icon" title="${escapeAttr(title)}">${PICONS.clock(11)}</span>`;
  const suffix = when ? ` · ${escapeHtml(when)}` : '';
  return `<span class="pane-tag pane-tag--schedule" title="${escapeAttr(title)}">${PICONS.clock(9)}${escapeHtml(name)}${suffix}</span>`;
}

// --- Wiring ---

/** Settings › Features › Conditions pauses tasks: read the list again when it is switched. */
export function followConditionsSwitch(): void {
  optionalApi()?.onGlobalSettingsChanged?.(({ changed }) => {
    if (changed?.includes('scheduleConditions')) void refreshSchedules();
  });
}

/** Start the session of every schedule main says is due (call once, when the page installs). */
export function subscribeScheduleDue(): void {
  if (typeof window !== 'undefined' && typeof maybe(window.api)?.onScheduleDue === 'function') {
    window.api.onScheduleDue((launch) => {
      launchScheduledSession(launch, { unattended: true }).catch((err: unknown) => console.error('[schedule] launch failed', err));
    });
  }
}
