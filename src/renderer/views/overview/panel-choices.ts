// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the panel's selects and CLI boxes offer (panel.ts), and the markup drawn with them.
import { createElement } from 'react';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { mountIsland } from '../../app/mount';
import { OverviewBar } from './OverviewBar';
import { OverviewPanel } from './OverviewPanel';
import type { Choice, OverviewPanelProps } from './OverviewPanel';
import { cliLabel } from './panel-parts';
import { outer, own, ovPanel } from './panel-state';
import type { OverviewPlace } from './panel-state';
import { OVERVIEW_LAYOUTS, OVERVIEW_LIMITS } from './session-overview-model';

/** The CLIs the filter offers: the switched-on ones (all of them until main says), Terminal, and any already chosen. */
export function overviewCliChoices(enabled: string[] | null | undefined, chosen: string[]): string[] {
  return SessionViewModel.CLIS.filter((cli) => cli === 'terminal' || !enabled || enabled.includes(cli) || chosen.includes(cli));
}

/** The projects and folders that hold sessions, each by its id or path, with its name. */
function sessionPlaces(): { projects: Map<string, string>; folders: Map<string, string> } {
  const projects = new Map<string, string>();
  const folders = new Map<string, string>();
  for (const session of outer.overviewSessions()) {
    const folder = outer.overviewFolderOf(session);
    if (folder.key && !folders.has(folder.key)) folders.set(folder.key, folder.label);
    const project = outer.overviewProjectOf(session);
    if (project && !projects.has(project.id)) projects.set(project.id, project.name);
  }
  return { projects, folders };
}

const projectName = (id: string): string => (outer.projectTreeAll()?.projects || []).find((p) => p.id === id)?.name || 'Project';

const byLabel = (a: [string, string], b: [string, string]): number => a[1].localeCompare(b[1]);

/**
 * The Place options: the projects and folders that hold sessions, by name, and
 * the place chosen even when it holds none now. A project's sessions
 * (overviewSessions) offer its folders; the caller leaves out its projects.
 */
export function overviewPlaceChoices(place: OverviewPlace | undefined): { projects: Choice[]; folders: Choice[] } {
  const { projects, folders } = sessionPlaces();
  if (place?.kind === 'folder' && !folders.has(place.path)) folders.set(place.path, outer.overviewFolderLabel(place.path));
  if (place?.kind === 'project' && !projects.has(place.id)) projects.set(place.id, projectName(place.id));
  return {
    projects: [...projects].sort(byLabel).map(([id, label]) => [`project:${id}`, label] as const),
    folders: [...folders].sort(byLabel).map(([path, label]) => [`folder:${path}`, label] as const),
  };
}

/** The agents the sessions are of, by name, and the one chosen even when none is of it now. */
function agentChoices(chosen: string | undefined): Choice[] {
  const names = new Map<string, string>();
  for (const session of outer.overviewSessions()) {
    if (session.agentId) names.set(session.agentId, session.agentName || 'Agent');
  }
  if (chosen && !names.has(chosen)) names.set(chosen, 'Agent');
  return [...names].sort(byLabel);
}

export function overviewPlaceValue(place: OverviewPlace | undefined): string {
  if (place?.kind === 'folder') return `folder:${place.path}`;
  if (place?.kind === 'project') return `project:${place.id}`;
  return 'all';
}

export function overviewPlaceFromValue(value: string): OverviewPlace {
  if (value.startsWith('folder:')) return { kind: 'folder', path: value.slice(7) };
  if (value.startsWith('project:')) return { kind: 'project', id: value.slice(8) };
  return null;
}

// ---- The panel ----

/** Whether the panel is a project's (its Cards have no project to filter, group or sort by). */
export function inProjectScope(): boolean {
  return !!outer.overviewProjectScope();
}

/** The lists the panel's selects and CLI boxes offer now (the markup's props). */
function overviewPanelProps(): OverviewPanelProps {
  const inProject = inProjectScope();
  const applied = outer.overviewAppliedPrefs();
  const f = applied.filters;
  const choices = own.overviewPlaceChoices(f.place);
  const agents = agentChoices(f.agent);
  const limit = (key: keyof typeof OVERVIEW_LIMITS): readonly [string, string] => [String(OVERVIEW_LIMITS[key][0]), String(OVERVIEW_LIMITS[key][1])];
  return {
    statusFilters: SessionViewModel.STATUS_FILTERS,
    pinFilters: SessionViewModel.PIN_FILTERS,
    periods: SessionViewModel.PERIODS,
    layouts: OVERVIEW_LAYOUTS,
    sorts: SessionViewModel.sortChoices(inProject),
    groups: SessionViewModel.groupChoices(inProject, true),
    clis: own.overviewCliChoices(ovPanel.clis, f.clis).map((cli) => [cli, cliLabel(cli)] as const),
    place: { all: inProject ? 'All folders' : 'All places', projects: inProject ? [] : choices.projects, folders: choices.folders },
    ...(agents.length ? { agents } : {}),
    limits: { n: limit('n'), cols: limit('cols'), rows: limit('rows'), cardWidth: limit('cardWidth'), cardHeight: limit('cardHeight') },
  };
}

/** Draws the markup into the panel's element when what its lists offer changed (or it was not drawn yet). */
export function paintOverviewPanel(el: HTMLElement, force = false): void {
  const props = overviewPanelProps();
  const key = JSON.stringify(props);
  if (!force && key === ovPanel.listsKey) return;
  ovPanel.listsKey = key;
  // The page's own host has the filters in a row; the sidebar and a project's popover, a column.
  mountIsland(el, createElement(el.classList.contains('ov-filterbar') ? OverviewBar : OverviewPanel, props), { sync: true });
}
