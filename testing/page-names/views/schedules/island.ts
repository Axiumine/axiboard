// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/schedules/island.ts (schedules.js's and squad-dialog.js's names), for the tests
// that drive a page by them (testing/page-names/README.md): the same names and wrappers the facades had.
import {
  decorateScheduleButton,
  deleteScheduleFlow,
  launchScheduledSession,
  loadSchedules,
  refreshSchedules,
  runScheduleNow,
  scheduleById,
  scheduleChipHtml,
  scheduleLastRunLabel,
  scheduleNextRunLabel,
  schedulePauseLabel,
  schedulesForFolder,
  schedulesForProject,
  toggleScheduleEnabled,
} from '../../../../src/renderer/views/schedules/schedules-model';
import { scheduleMenuItems, showFolderScheduleMenu, showProjectScheduleMenu } from '../../../../src/renderer/views/schedules/schedule-menus';
import type { Schedule, ScheduleLaunch, ScheduleMenuItem, SchedulePlace, ScheduleProject, ScheduledSession } from '../../../../src/renderer/views/schedules/schedules-model';
import { showScheduleDialog } from '../../../../src/renderer/views/schedules/ScheduleDialog';
import type { ScheduleDialogOptions } from '../../../../src/renderer/views/schedules/ScheduleDialog';
import { showSquadDialog, squadDialogHtml, squadMembersHtml, squadRequest } from '../../../../src/renderer/views/schedules/squad-dialog';
import type { SquadProject } from '../../../../src/renderer/views/schedules/squad-dialog';
import { pageWindow } from '../../publish';

type Target = Record<string, unknown>;

const on =
  (target: Target) =>
  (name: string, value: unknown): void => {
    target[name] = value;
  };

/** schedules.js's globals. */
export function installSchedules(target: Target = pageWindow()): void {
  const publish = on(target);
  publish('loadSchedules', () => loadSchedules());
  publish('scheduleById', (id: string) => scheduleById(id));
  publish('schedulesForFolder', (projectPath: string) => schedulesForFolder(projectPath));
  publish('schedulesForProject', (project: ScheduleProject | null | undefined) => schedulesForProject(project));
  publish('schedulePauseLabel', (schedule: Schedule, project?: ScheduleProject | null) => schedulePauseLabel(schedule, project));
  publish('scheduleNextRunLabel', (schedule: Schedule, project?: ScheduleProject | null) => scheduleNextRunLabel(schedule, project));
  publish('scheduleLastRunLabel', (schedule: Schedule) => scheduleLastRunLabel(schedule));
  publish('launchScheduledSession', (launch: ScheduleLaunch | null | undefined, options?: { unattended?: boolean }) => launchScheduledSession(launch, options));
  publish('runScheduleNow', (schedule: Schedule) => runScheduleNow(schedule));
  publish('toggleScheduleEnabled', (schedule: Schedule) => toggleScheduleEnabled(schedule));
  publish('deleteScheduleFlow', (schedule: Schedule) => deleteScheduleFlow(schedule));
  publish('refreshSchedules', () => refreshSchedules());
  publish('scheduleMenuItems', (schedules: Schedule[], place: SchedulePlace, project?: ScheduleProject | null): ScheduleMenuItem[] => scheduleMenuItems(schedules, place, project));
  publish('showFolderScheduleMenu', (projectPath: string, anchor: Element) => showFolderScheduleMenu(projectPath, anchor));
  publish('showProjectScheduleMenu', (project: ScheduleProject, anchor: Element) => showProjectScheduleMenu(project, anchor));
  publish('decorateScheduleButton', (btn: HTMLElement, schedules: Schedule[]) => decorateScheduleButton(btn, schedules));
  publish('scheduleChipHtml', (session: ScheduledSession | null | undefined, options?: { compact?: boolean }) => scheduleChipHtml(session, options));
  publish('showScheduleDialog', (options?: ScheduleDialogOptions) => showScheduleDialog(options));
}

/** squad-dialog.js's globals. */
export function installSquad(target: Target = pageWindow()): void {
  const publish = on(target);
  publish('squadMembersHtml', (presetId: string, chosen?: Record<string, string>) => squadMembersHtml(presetId, chosen));
  publish('squadDialogHtml', (project: SquadProject) => squadDialogHtml(project));
  publish('squadRequest', (project: { id: string }, values: Parameters<typeof squadRequest>[1]) => squadRequest(project, values));
  publish('showSquadDialog', (project: SquadProject) => showSquadDialog(project));
}

export function installSchedulesIsland(target: Target = pageWindow()): void {
  installSchedules(target);
  installSquad(target);
}
