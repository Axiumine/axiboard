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
// It imports what it calls (loadProjects, showContextMenu, PICONS, the
// schedule-time functions, launchNewSession: its owner's chain, which the
// project and session windows wrap).
import type { Schedule, ScheduleLaunch } from '../../../common/ipc/p3-answers';
import { launchNewSession } from '../../app/shell/open-session';
import { loadProjects } from '../../app/shell/projects';
import { optionalApi } from '../../state/optional-api';
import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry } from '../../ui/menu-model';
import { PICONS } from '../../ui/icons';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { escapeHtml, formatDate, shortProjectPath } from '../../ui/utils';
import * as SessionConfig from '../../../../shared/src/session-config';
import { describeNextRun, describeTiming, nextDueAt } from './schedule-time-globals';
import { showScheduleCalendar } from './ScheduleCalendar';
import { showScheduleDialog } from './ScheduleDialog';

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

/** "10:15", with the date when it was not today. */
function checkTime(at: string): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = date.toDateString() === new Date().toDateString() ? '' : `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, `;
  return `${day}${time}`;
}

/** "Last check 10:15: nothing new". */
const lastCheckLabel = ({ at, text }: { at: string; text: string }): string => `Last check ${checkTime(at)}: ${text}`;

/** Why it did not start, check by check, the latest first. */
function showSkips({ name, skips = [] }: Schedule): void {
  const lines = skips.map(({ at, text, times }) => {
    const many = times > 1 ? ' (' + String(times) + ' checks in a row)' : '';
    return `${checkTime(at)}: ${text}${many}`;
  });
  alertOnTarget(`“${name}” did not start:\n\n${lines.join('\n')}`);
}

// --- Launching ---

/** Start the session for a schedule main says is due. Never steals focus. */
export async function launchScheduledSession(launch: ScheduleLaunch | null | undefined, { unattended = false }: { unattended?: boolean } = {}): Promise<void> {
  if (!launch || launch.error || !launch.schedule || !launch.target) return;
  const { schedule, target, runtime } = launch;
  const runtimeId = runtime || 'claude';
  const defaults = await window.api.getEffectiveSettings(target.projectPath);
  const options = SessionConfig.resolveOptions(runtimeId, defaults, schedule.sessionConfig?.[runtimeId] || {});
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

// --- The dropdown ---

/**
 * Menu rows for a list of schedules, each with its own submenu, then a row to
 * add one. `place` says where a new one goes: { projectId, trackId } or { cwd }.
 */
export function scheduleMenuItems(schedules: Schedule[], place: SchedulePlace, project: ScheduleProject | null = null): ScheduleMenuItem[] {
  const items: ScheduleMenuItem[] = [];
  if (schedules.length) {
    items.push({ head: 'Scheduled tasks' });
    for (const s of schedules) {
      const paused = schedulePauseLabel(s, project);
      items.push({
        label: s.name,
        icon: PICONS.clock(13),
        muted: !!paused,
        hint: paused || scheduleNextRunLabel(s, project),
        submenu: [
          { head: describeTiming(s) },
          ...(s.lastCheck && !s.conditionsOff ? [{ head: lastCheckLabel(s.lastCheck) }] : []),
          ...(s.skips ? [{ label: 'Skipped starts…', icon: PICONS.clock(13), onClick: () => showSkips(s) }] : []),
          { label: 'Edit…', icon: PICONS.pencil(13), onClick: () => showScheduleDialog({ schedule: s, project }) },
          { label: 'Run now', icon: PICONS.play(13), onClick: () => runScheduleNow(s) },
          { label: s.enabled ? 'Turn off' : 'Turn on', icon: PICONS.check(13), onClick: () => toggleScheduleEnabled(s) },
          { sep: true },
          { label: 'Delete…', icon: PICONS.trash(13), danger: true, onClick: () => deleteScheduleFlow(s) },
        ],
      });
    }
    items.push({ sep: true });
  }
  items.push({ label: 'New scheduled task…', icon: PICONS.plus(13), onClick: () => showScheduleDialog({ ...place, project }) });
  return items;
}

/** The calendar of these schedules: the ones that are on, each opening its dialog; `skipped` counts those that are off or paused. */
export function showSchedulesCalendar(schedules: Schedule[], title: string, project: ScheduleProject | null = null): void {
  const planned = schedules.filter((s) => !schedulePauseLabel(s, project));
  showScheduleCalendar({ schedules: planned, title, skipped: schedules.length - planned.length, onOpen: (s) => showScheduleDialog({ schedule: s, project }) });
}

const calendarItem = (schedules: Schedule[], title: string, project: ScheduleProject | null = null): ScheduleMenuItem => ({ label: 'Calendar…', icon: PICONS.dashboard(13), onClick: () => showSchedulesCalendar(schedules, title, project) });

/** The Sessions-tab clock: straight to the dialog when the folder has none, else the list. */
export function showFolderScheduleMenu(projectPath: string, anchor: Element): void {
  const schedules = schedulesForFolder(projectPath);
  if (!schedules.length) {
    showScheduleDialog({ cwd: projectPath });
    return;
  }
  showContextMenu([...scheduleMenuItems(schedules, { cwd: projectPath }), calendarItem(schedules, shortProjectPath(projectPath))] as MenuEntry[], { anchor });
}

/** The project view's Schedules button: rows grouped by track. */
export function showProjectScheduleMenu(project: ScheduleProject, anchor: Element): void {
  const schedules = schedulesForProject(project);
  if (!schedules.length) {
    showScheduleDialog({ projectId: project.id, trackId: null, project });
    return;
  }
  const items: ScheduleMenuItem[] = [];
  const groups: { track: ScheduleTrack | null; list: Schedule[] }[] = [{ track: null, list: schedules.filter((s) => !s.trackId) }];
  for (const t of project.tracks || []) groups.push({ track: t, list: schedules.filter((s) => s.trackId === t.id) });
  for (const g of groups) {
    if (!g.list.length) continue;
    const rows = scheduleMenuItems(g.list, { projectId: project.id, trackId: g.track?.id || null }, project);
    // One heading per track, then its rows without the generic one.
    items.push({ head: g.track ? g.track.name : 'General' });
    items.push(...rows.filter((r) => !r.head && !(r.label && r.label.startsWith('New scheduled'))).filter((r) => !r.sep));
  }
  items.push({ sep: true });
  items.push({ label: 'New scheduled task…', icon: PICONS.plus(13), onClick: () => showScheduleDialog({ projectId: project.id, trackId: null, project }) });
  items.push(calendarItem(schedules, project.name || 'this project', project));
  showContextMenu(items as MenuEntry[], { anchor });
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

/**
 * "clock Name · 9:00 AM" for a session a schedule started, else ''.
 * `compact` shows the clock alone; the task's name and time stay in the tooltip.
 */
export function scheduleChipHtml(session: ScheduledSession | null | undefined, { compact = false }: { compact?: boolean } = {}): string {
  if (!session?.scheduleId) return '';
  const schedule = scheduleById(session.scheduleId);
  const name = schedule ? schedule.name : 'Scheduled';
  const at = Date.parse(session.scheduledAt || '');
  const when = Number.isFinite(at) ? new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
  const title = `Started by the scheduled task “${name}”` + (Number.isFinite(at) ? ` at ${new Date(at).toLocaleString()}` : '');
  if (compact) return `<span class="pane-tag pane-tag--schedule pane-tag--icon" title="${escapeHtml(title)}">${PICONS.clock(11)}</span>`;
  return `<span class="pane-tag pane-tag--schedule" title="${escapeHtml(title)}">${PICONS.clock(9)}${escapeHtml(name)}${when ? ` · ${escapeHtml(when)}` : ''}</span>`;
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
  if (typeof window !== 'undefined' && window.api?.onScheduleDue) {
    window.api.onScheduleDue((launch) => {
      launchScheduledSession(launch, { unattended: true }).catch((err: unknown) => console.error('[schedule] launch failed', err));
    });
  }
}
