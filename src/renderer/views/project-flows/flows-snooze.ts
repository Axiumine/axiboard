// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Snooze (flows.ts). Hidden until a wake time; the sessions keep running. The decision is made
// from the clock at render (see snooze.js), so waking costs nothing and the
// only timer is the one below, armed at the earliest wake.
import { nextWakeDelayMs, projectSnoozed, resolveSnoozePresets, snoozeWakeDescription, toLocalInputValue } from '../../../../shared/src/snooze';
import { alertOnTarget } from '../../ui/overlay-target';
import { escapeHtml } from '../../ui/utils';
import { listenOnThisWindow } from '../sidebar/owner-document';
import type { FlowProject, FlowsEnv } from './flows-env';
import { answer } from './flows-types';
import type { FlowContext, FlowMenuItem, ProjectFlows } from './flows-types';

/** The one wake timer of a flows object. */
interface Wake {
  timer: number | null;
}

/** Snoozed as the list sees it: the wake time is ahead and no session needs input. */
function isProjectSnoozed(env: FlowsEnv, project: FlowProject): boolean {
  return projectSnoozed(project, Date.now(), env.groupState(env.projectSessionsAll(project)) === 'attention');
}

/** Code unit order, as a sort with no comparator has it. */
const byCodeUnit = (a: string, b: string): number => Number(a > b) - Number(a < b);

const projectSnoozedKey = ({ flows }: FlowContext, projects: readonly FlowProject[]): string =>
  projects
    .filter((p) => flows().isProjectSnoozed(p))
    .map((p) => p.id)
    .sort(byCodeUnit)
    .join('|');

/**
 * One timer for the whole list, and none while nothing is snoozed. A late
 * timer (a throttled background window, a laptop asleep past the hour) only
 * delays the repaint: focus and the session poll compare against the clock
 * too, so the list catches up on its own.
 */
function armProjectWakeTimer(env: FlowsEnv, wake: Wake, projects: readonly FlowProject[]): void {
  if (wake.timer) {
    window.clearTimeout(wake.timer);
    wake.timer = null;
  }
  const delay = nextWakeDelayMs([...projects], Date.now());
  if (delay === null) return;
  wake.timer = window.setTimeout(() => {
    wake.timer = null;
    env.renderProjectList();
  }, delay);
}

async function snoozeProject(env: FlowsEnv, project: FlowProject, snoozedUntil: string | null): Promise<void> {
  const result = answer(await window.api.updateProject(project.id, { snoozedUntil }));
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  // Out of sight means the page too: snoozing the open project closes it.
  // The shelf itself is left as the user set it; it starts collapsed.
  if (snoozedUntil && env.projectsUi.selectedProjectId === project.id) {
    env.projectsUi.selectedProjectId = null;
    env.saveProjectsUi();
    env.leaveProjectViews();
    env.placeholder.style.display = '';
  }
  env.loadProjects();
}

async function pickSnoozeTime({ env, flows }: FlowContext, project: FlowProject): Promise<void> {
  const now = new Date();
  const suggested = new Date(now.getTime() + 60 * 60 * 1000);
  suggested.setMinutes(0, 0, 0);
  const value = await env.showPromptDialog({
    title: `Snooze ${project.name}`,
    label: 'Wake up at',
    confirm: 'Snooze',
    type: 'datetime-local',
    value: toLocalInputValue(suggested),
    min: toLocalInputValue(now),
    help: 'The project moves to the Snoozed shelf until then. Its sessions keep running.',
  });
  if (!value) return;
  const wake = new Date(value);
  if (!Number.isFinite(wake.getTime()) || wake.getTime() <= Date.now()) {
    alertOnTarget('Pick a time in the future.');
    return;
  }
  void flows().snoozeProject(project, wake.toISOString());
}

function snoozeSubmenu({ flows }: FlowContext, project: FlowProject): FlowMenuItem[] {
  const items: FlowMenuItem[] = resolveSnoozePresets(new Date()).map((p) => ({ label: p.label, hint: p.whenLabel, onClick: () => flows().snoozeProject(project, p.snoozedUntil) }));
  items.push({ sep: true }, { label: 'Pick a time…', onClick: () => flows().pickSnoozeTime(project) });
  return items;
}

/** The snooze rows of a project menu. A finished project has none; one that needs input cannot hide. */
function snoozeMenuItems({ env, flows }: FlowContext, project: FlowProject): FlowMenuItem[] {
  if (project.status === 'done') return [];
  if (env.groupState(env.projectSessionsAll(project)) === 'attention') {
    return [{ label: 'Snooze', icon: env.PICONS.clock(14), disabled: true, hint: 'needs input' }];
  }
  if (flows().isProjectSnoozed(project)) {
    return [
      { label: 'Wake now', icon: env.PICONS.clock(14), hint: `wakes ${snoozeWakeDescription(String(project.snoozedUntil))}`, onClick: () => flows().wakeProject(project) },
      { label: 'Snooze again', icon: env.PICONS.clock(14), submenu: flows().snoozeSubmenu(project) },
    ];
  }
  return [{ label: 'Snooze', icon: env.PICONS.clock(14), submenu: flows().snoozeSubmenu(project) }];
}

function projectStatusChip({ flows }: FlowContext, project: FlowProject): string {
  if (project.status === 'done') return '<span class="ws-chip ws-chip--status done">Done</span>';
  if (flows().isProjectSnoozed(project)) return `<span class="ws-chip ws-chip--status snoozed" title="Wakes ${escapeHtml(snoozeWakeDescription(String(project.snoozedUntil)))}">Snoozed</span>`;
  return '<span class="ws-chip ws-chip--status active">Active</span>';
}

// The app can come back from a sleep or a throttled background window after
// a wake time passed. Focus is the moment the user looks, so repaint then.
function installFocusRepaint(env: FlowsEnv): void {
  // Installed before the sidebar bridge: this window only, as before.
  listenOnThisWindow('window', 'focus', () => {
    if ((env.currentProjectTree()?.projects || []).some((p) => p.snoozedUntil)) env.renderProjectList();
  });
}

type SnoozeFlows = Pick<ProjectFlows, 'isProjectSnoozed' | 'projectSnoozedKey' | 'armProjectWakeTimer' | 'snoozeProject' | 'wakeProject' | 'pickSnoozeTime' | 'snoozeSubmenu' | 'snoozeMenuItems' | 'projectStatusChip' | 'installFocusRepaint'>;

export function snoozeFlows(context: FlowContext): SnoozeFlows {
  const { env, flows } = context;
  const wake: Wake = { timer: null };
  return {
    isProjectSnoozed: (project) => isProjectSnoozed(env, project),
    projectSnoozedKey: (projects) => projectSnoozedKey(context, projects),
    armProjectWakeTimer: (projects) => armProjectWakeTimer(env, wake, projects),
    snoozeProject: (project, snoozedUntil) => snoozeProject(env, project, snoozedUntil),
    wakeProject: (project) => flows().snoozeProject(project, null),
    pickSnoozeTime: (project) => pickSnoozeTime(context, project),
    snoozeSubmenu: (project) => snoozeSubmenu(context, project),
    snoozeMenuItems: (project) => snoozeMenuItems(context, project),
    projectStatusChip: (project) => projectStatusChip(context, project),
    installFocusRepaint: () => installFocusRepaint(env),
  };
}
