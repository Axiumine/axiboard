// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the scheduled tasks: the dropdown of a folder's or a project's clock, and the calendar. They open the
// dialog, which saves and then reads the list again from schedules-model.ts, so they are above both.
import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry } from '../../ui/menu-model';
import { PICONS } from '../../ui/icons';
import { alertOnTarget } from '../../ui/overlay-target';
import { shortProjectPath } from '../../ui/utils';
import { describeTiming } from './schedule-time-globals';
import { showScheduleCalendar } from './ScheduleCalendar';
import { showScheduleDialog } from './ScheduleDialog';
import { deleteScheduleFlow, runScheduleNow, scheduleNextRunLabel, schedulePauseLabel, schedulesForFolder, schedulesForProject, toggleScheduleEnabled } from './schedules-model';
import type { Schedule, ScheduleMenuItem, SchedulePlace, ScheduleProject, ScheduleTrack } from './schedules-model';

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

/** One track's schedules; no track for the ones of the project itself. */
interface TrackGroup {
  track: ScheduleTrack | null;
  list: Schedule[];
}

/** A track's part of the project's menu: one heading, then its rows without the generic ones. */
function trackRows(project: ScheduleProject, projectId: string | null, { track, list }: TrackGroup): ScheduleMenuItem[] {
  const rows = scheduleMenuItems(list, { projectId, trackId: track?.id || null }, project);
  const own = rows.filter((r) => !r.head && !(r.label && r.label.startsWith('New scheduled'))).filter((r) => !r.sep);
  return [{ head: track ? (track.name ?? '') : 'General' }, ...own];
}

/** The project view's Schedules button: rows grouped by track. */
export function showProjectScheduleMenu(project: ScheduleProject, anchor: Element): void {
  const projectId = project.id ?? null;
  const schedules = schedulesForProject(project);
  if (!schedules.length) {
    showScheduleDialog({ projectId, trackId: null, project });
    return;
  }
  const items: ScheduleMenuItem[] = [];
  const groups: TrackGroup[] = [{ track: null, list: schedules.filter((s) => !s.trackId) }];
  for (const t of project.tracks || []) groups.push({ track: t, list: schedules.filter((s) => s.trackId === t.id) });
  for (const g of groups) {
    if (g.list.length) items.push(...trackRows(project, projectId, g));
  }
  items.push({ sep: true });
  items.push({ label: 'New scheduled task…', icon: PICONS.plus(13), onClick: () => showScheduleDialog({ projectId, trackId: null, project }) });
  items.push(calendarItem(schedules, project.name || 'this project', project));
  showContextMenu(items, { anchor });
}
