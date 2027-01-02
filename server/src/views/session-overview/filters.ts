// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Filter & view" of the Session Overview: the settings of the Sessions list (view-choices), the place, and the grid.
// And the filters that hide sessions, as the chips over the page that take each one off.
import { OVERVIEW_LAYOUTS, OVERVIEW_LIMITS } from '@axiboard/shared/session-overview';
import { CLI_LABELS, PERIODS, PIN_FILTERS, STATUS_FILTERS, type Place, type SessionFilters, type SessionView } from '@axiboard/shared/session-view-model';
import type { Choice, Dialogs } from '../../ui/contract';
import { settingsOf } from '../sessions/view-choices';
import { DEFAULT_PAGE, type PagePrefs } from './prefs';

/** The names the place and agent filters are chosen from. */
export interface Names {
  readonly projects: readonly (readonly [string, string])[];
  readonly folders: readonly (readonly [string, string])[];
  readonly agents: readonly Choice[];
}

export interface PageSetting {
  readonly title: string;
  readonly now: string;
  readonly choices: readonly Choice[];
  readonly set: (prefs: PagePrefs, id: string) => PagePrefs;
}

export const placeValue = (place: Place | null): string => {
  if (!place) return 'all';
  return place.kind === 'folder' ? `folder:${place.path}` : `project:${place.id}`;
};

export function placeFrom(value: string): Place | null {
  if (value.startsWith('folder:')) return { kind: 'folder', path: value.slice('folder:'.length) };
  return value.startsWith('project:') ? { kind: 'project', id: value.slice('project:'.length) } : null;
}

const filtered = (prefs: PagePrefs, part: Partial<SessionFilters>): PagePrefs => ({ ...prefs, view: { ...prefs.view, filters: { ...prefs.view.filters, ...part } } });

const labelIn = (list: readonly (readonly [string, string])[], value: string): string => list.find(([id]) => id === value)?.[1] ?? value;

export function placeName(place: Place, { projects, folders }: Names): string {
  if (place.kind === 'folder') return labelIn(folders, place.path);
  return projects.find(([id]) => id === place.id)?.[1] ?? 'Project';
}

const PLACE_KINDS = { folder: 'Folder', project: 'Project' } as const;

/** The projects and the folders a place filter offers: no project on a project's page. */
export function placeChoices(names: Names, inProject: boolean): Choice[] {
  const projects = inProject ? [] : names.projects.map(([id, name]) => ({ id: `project:${id}`, title: `Project: ${name}` }));
  const folders = names.folders.map(([path, name]) => ({ id: `folder:${path}`, title: `Folder: ${name}` }));
  return [...projects, ...folders];
}

function placeSetting({ view }: PagePrefs, names: Names, inProject: boolean): PageSetting {
  const listed = [{ id: 'all', title: inProject ? 'All folders' : 'All places' }, ...placeChoices(names, inProject)];
  const { place } = view.filters;
  const now = placeValue(place);
  // The place chosen is offered even when no session is in it now, as on the desktop; no project on a project's page.
  const kept = place && !(inProject && place.kind === 'project') && !listed.some((choice) => choice.id === now) ? [{ id: now, title: `${PLACE_KINDS[place.kind]}: ${placeName(place, names)}` }] : [];
  return { title: 'Place', now, choices: [...listed, ...kept], set: (was, id) => filtered(was, { place: placeFrom(id) }) };
}

const numbers = ([least, most]: readonly [number, number]): Choice[] => Array.from({ length: most - least + 1 }, (_, at) => ({ id: String(least + at), title: String(least + at) }));

function gridSettings({ mode, cols, rows }: PagePrefs): PageSetting[] {
  return [
    { title: 'Layout', now: mode, choices: OVERVIEW_LAYOUTS.map(([id, title]) => ({ id, title })), set: (was, id) => ({ ...was, mode: OVERVIEW_LAYOUTS.find(([value]) => value === id)?.[0] ?? was.mode }) },
    { title: 'Columns', now: String(cols), choices: numbers(OVERVIEW_LIMITS.cols), set: (was, id) => ({ ...was, cols: Number(id) }) },
    { title: 'Rows', now: String(rows), choices: numbers(OVERVIEW_LIMITS.rows), set: (was, id) => ({ ...was, rows: Number(id) }) },
  ];
}

/** One press, with nothing to choose: back to the defaults. */
const reset = (title: string, set: (was: PagePrefs) => PagePrefs): PageSetting => ({ title, now: '', choices: [], set });

export function pageSettings(prefs: PagePrefs, names: Names, inProject: boolean): PageSetting[] {
  const listed = settingsOf(prefs.view, inProject, names.agents).map(({ title, now, choices, set }): PageSetting => ({ title, now, choices, set: (was, id) => ({ ...was, view: set(was.view, id) }) }));
  return [...listed, placeSetting(prefs, names, inProject), ...gridSettings(prefs), reset('Reset filters', (was) => ({ ...was, view: { ...was.view, filters: DEFAULT_PAGE.view.filters } })), reset('Reset view', (was) => ({ ...was, mode: DEFAULT_PAGE.mode, cols: DEFAULT_PAGE.cols, rows: DEFAULT_PAGE.rows }))];
}

/** Asks which setting, then which value; null when the user leaves it. */
export async function askPage(dialogs: Dialogs, prefs: PagePrefs, { names, inProject }: { names: Names; inProject: boolean }): Promise<PagePrefs | null> {
  const settings = pageSettings(prefs, names, inProject);
  const titled = ({ title, now, choices }: PageSetting): string => (choices.length ? `${title}: ${choices.find((choice) => choice.id === now)?.title ?? now}` : title);
  const picked = await dialogs.pick({ title: 'Filter & view', choices: settings.map((setting) => ({ id: setting.title, title: titled(setting) })) });
  const setting = settings.find((one) => one.title === picked);
  if (!setting) return null;
  if (!setting.choices.length) return setting.set(prefs, '');
  const value = await dialogs.pick({ title: setting.title, choices: setting.choices, initial: setting.now });
  return value === null ? null : setting.set(prefs, value);
}

/** Whether a change of choices puts the cards in the new order: a filter, a sort, a grouping, or more sessions listed. */
export function resorts(before: SessionView, after: SessionView): boolean {
  const key = ({ filters, sort, group }: SessionView): string => JSON.stringify([filters, sort, group.by]);
  return key(before) !== key(after) || (after.includeClosed && !before.includeClosed) || (after.showArchived && !before.showArchived);
}

export interface Chip<T = SessionView> {
  readonly label: string;
  /** What is kept without that filter: the view, or the choices of the list. */
  readonly off: T;
}

/** The chips of the filters that the list and the overview share, in groups: each page has its own order of them. */
export function filterChips<T>({ status, pinned, clis, period }: SessionFilters, off: (part: Partial<SessionFilters>) => T): Record<'states' | 'clis' | 'period', Chip<T>[]> {
  return {
    states: [...(status === 'all' ? [] : [{ label: labelIn(STATUS_FILTERS, status), off: off({ status: 'all' }) }]), ...(pinned === 'all' ? [] : [{ label: labelIn(PIN_FILTERS, pinned), off: off({ pinned: 'all' }) }])],
    clis: clis.map((cli) => ({ label: CLI_LABELS[cli], off: off({ clis: clis.filter((one) => one !== cli) }) })),
    period: period === 'any' ? [] : [{ label: labelIn(PERIODS, period), off: off({ period: 'any' }) }],
  };
}

const without = (view: SessionView, part: Partial<SessionFilters>): SessionView => ({ ...view, filters: { ...view.filters, ...part } });

function agentChip(view: SessionView, { agents }: Names): Chip[] {
  const { agent, ...filters } = view.filters;
  return agent ? [{ label: agents.find((one) => one.id === agent)?.title ?? 'Agent', off: { ...view, filters } }] : [];
}

/** The filters that hide sessions, as chips. */
export function chipsOf(view: SessionView, names: Names): Chip[] {
  const { place } = view.filters;
  const { states, clis, period } = filterChips(view.filters, (part) => without(view, part));
  return [...states, ...clis, ...period, ...(place ? [{ label: placeName(place, names), off: without(view, { place: null }) }] : []), ...agentChip(view, names)];
}
