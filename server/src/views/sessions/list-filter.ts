// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Filter & view" of the Sessions list, as the desktop's: grouping and order, and the filters, several CLIs, agents and
// places at once. And the filters that hide sessions, as the chips over the list that take each one off.
import type { Session } from '@axiboard/shared/remote/dto';
import { folderOf, projectOf, type PlaceProject } from '@axiboard/shared/session-places';
import { CLIS, CLI_LABELS, defaults, groupChoices, PERIODS, PIN_FILTERS, STATUS_FILTERS, type SessionFilters, type SessionView } from '@axiboard/shared/session-view-model';
import type { Choice, Dialogs } from '../../ui/contract';
import { placeFrom, placeName, placeValue, type Names } from '../session-overview/filters';
import type { ListChoices } from './list-choices';
import { agentChoices, settingsOf } from './view-choices';

/** The names the place and agent filters are chosen from: those of the sessions there are. */
export function namesOf(sessions: readonly Session[], projects: readonly PlaceProject[]): Names {
  const folders = new Map(sessions.map((session) => folderOf(session, projects)).map(({ key, label }) => [key, label]));
  const inProjects = new Map(sessions.flatMap((session) => projectOf(session, projects) ?? []).map(({ id, name }) => [id, name]));
  const byName = (entries: ReadonlyMap<string, string>): [string, string][] => [...entries].toSorted((a, b) => a[1].localeCompare(b[1]));
  return { projects: byName(inProjects), folders: byName(folders), agents: agentChoices(sessions) };
}

export interface ListSetting {
  readonly title: string;
  /** What it is now, in words. */
  readonly now: string;
  /** Asks for another value; null when the user leaves it. */
  readonly ask: (dialogs: Dialogs) => Promise<ListChoices | null>;
}

interface One {
  readonly title: string;
  readonly choices: readonly Choice[];
  readonly now: string;
  readonly set: (id: string) => ListChoices;
}

function one({ title, choices, now, set }: One): ListSetting {
  const ask = async (dialogs: Dialogs): Promise<ListChoices | null> => {
    const id = await dialogs.pick({ title, choices, initial: now });
    return id === null ? null : set(id);
  };
  return { title, now: choices.find((choice) => choice.id === now)?.title ?? now, ask };
}

const ALL = 'all';
const DONE = 'done';

interface Many {
  readonly title: string;
  /** The choice of none of them, which lists everything. */
  readonly all: string;
  readonly options: readonly Choice[];
  readonly chosen: readonly string[];
  readonly set: (ids: readonly string[]) => ListChoices;
}

const toggled = (ids: readonly string[], id: string): string[] => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]);

/** Several at once: each pick puts one in or takes it out, until "Done" or Escape. */
async function askMany(dialogs: Dialogs, { title, all, options, chosen }: Many): Promise<readonly string[]> {
  let ids = chosen;
  let at = ALL;
  for (;;) {
    const marked = options.map((option) => ({ ...option, title: `${ids.includes(option.id) ? '✓' : ' '} ${option.title}` }));
    const picked = await dialogs.pick({ title, choices: [{ id: ALL, title: all }, ...marked, { id: DONE, title: 'Done' }], initial: at });
    if (picked === null || picked === DONE) return ids;
    ids = picked === ALL ? [] : toggled(ids, picked);
    at = picked;
  }
}

function many(asked: Many): ListSetting {
  const names = asked.options.filter((option) => asked.chosen.includes(option.id)).map((option) => option.title);
  return { title: asked.title, now: names.join(', ') || asked.all, ask: async (dialogs) => asked.set(await askMany(dialogs, asked)) };
}

const withView = (choices: ListChoices, view: SessionView): ListChoices => ({ ...choices, view });

const filtered = (choices: ListChoices, part: Partial<SessionFilters>): ListChoices => withView(choices, { ...choices.view, filters: { ...choices.view.filters, ...part } });

function groupSetting(choices: ListChoices, inProject: boolean): ListSetting {
  const groups = groupChoices(inProject, true);
  const offered = [...groups.map(([id, title]) => ({ id, title })), { id: 'track', title: 'Track' }];
  const set = (id: string): ListChoices => {
    const by = groups.find(([value]) => value === id)?.[0] ?? 'none';
    return { ...choices, byTrack: id === 'track', view: { ...choices.view, group: { by } } };
  };
  return one({ title: 'Group by', choices: offered, now: choices.byTrack ? 'track' : choices.view.group.by, set });
}

/** Those chosen that no session has now are offered too, so that they can be taken off. */
const withGone = (options: readonly Choice[], chosen: readonly string[], title: (id: string) => string): Choice[] => [...options, ...chosen.filter((id) => !options.some((option) => option.id === id)).map((id) => ({ id, title: title(id) }))];

function placeSetting(choices: ListChoices, names: Names, inProject: boolean): ListSetting {
  const projects = inProject ? [] : names.projects.map(([id, name]) => ({ id: `project:${id}`, title: `Project: ${name}` }));
  const folders = names.folders.map(([path, name]) => ({ id: `folder:${path}`, title: `Folder: ${name}` }));
  const chosen = choices.places.map(placeValue);
  const goneName = (id: string): string => choices.places.flatMap((place) => (placeValue(place) === id ? [placeName(place, names)] : [])).join('');
  const set = (ids: readonly string[]): ListChoices => ({ ...choices, places: ids.map(placeFrom).filter((place) => place !== null) });
  return many({ title: 'Place', all: inProject ? 'All folders' : 'All places', options: withGone([...projects, ...folders], chosen, goneName), chosen, set });
}

function agentSetting(choices: ListChoices, names: Names): ListSetting[] {
  if (!names.agents.length && !choices.agents.length) return [];
  const options = withGone(names.agents, choices.agents, () => 'Agent');
  return [many({ title: 'Agent', all: 'All agents', options, chosen: choices.agents, set: (ids) => ({ ...choices, agents: ids }) })];
}

function cliSetting(choices: ListChoices): ListSetting {
  const options = CLIS.map((cli) => ({ id: cli, title: CLI_LABELS[cli] }));
  return many({ title: 'CLI', all: 'All CLIs', options, chosen: choices.view.filters.clis, set: (ids) => filtered(choices, { clis: CLIS.filter((cli) => ids.includes(cli)) }) });
}

/** The settings the Session Overview has in the same words, each with its one value. */
function shared(choices: ListChoices, inProject: boolean): ListSetting[] {
  return settingsOf(choices.view, inProject)
    .filter(({ title }) => title !== 'Group by' && title !== 'CLI')
    .map(({ title, now, choices: offered, set }) => one({ title, choices: offered, now, set: (id) => withView(choices, set(choices.view, id)) }));
}

export interface ListChip {
  readonly label: string;
  /** The choices without that filter. */
  readonly off: ListChoices;
}

const labelIn = (list: readonly (readonly [string, string])[], value: string): string => String(Object.fromEntries(list)[value]);

function viewChips(choices: ListChoices): ListChip[] {
  const { status, pinned, period, clis } = choices.view.filters;
  return [
    ...(status === 'all' ? [] : [{ label: labelIn(STATUS_FILTERS, status), off: filtered(choices, { status: 'all' }) }]),
    ...(pinned === 'all' ? [] : [{ label: labelIn(PIN_FILTERS, pinned), off: filtered(choices, { pinned: 'all' }) }]),
    ...(period === 'any' ? [] : [{ label: labelIn(PERIODS, period), off: filtered(choices, { period: 'any' }) }]),
    ...clis.map((cli) => ({ label: CLI_LABELS[cli], off: filtered(choices, { clis: clis.filter((other) => other !== cli) }) })),
  ];
}

/** The filters that hide sessions, as chips. */
export function chipsOfList(choices: ListChoices, names: Names): ListChip[] {
  const places = choices.places.map((place, at) => ({ label: placeName(place, names), off: { ...choices, places: choices.places.filter((_, other) => other !== at) } }));
  const agents = choices.agents.map((id) => ({ label: names.agents.find((agent) => agent.id === id)?.title ?? 'Agent', off: { ...choices, agents: choices.agents.filter((other) => other !== id) } }));
  return [...viewChips(choices), ...places, ...agents];
}

export const resetFilters = (choices: ListChoices): ListChoices => ({ ...filtered(choices, defaults().filters), places: [], agents: [] });

export function settingsOfList(choices: ListChoices, names: Names, inProject: boolean): ListSetting[] {
  const rest = shared(choices, inProject);
  const shownFrom = rest.findIndex(({ title }) => title === 'Closed sessions');
  const reset = chipsOfList(choices, names).length ? [{ title: 'Reset filters', now: '', ask: () => Promise.resolve(resetFilters(choices)) }] : [];
  return [groupSetting(choices, inProject), ...rest.slice(0, shownFrom), placeSetting(choices, names, inProject), ...agentSetting(choices, names), cliSetting(choices), ...rest.slice(shownFrom), ...reset];
}

/** Asks which setting, then which value; null when the user leaves it. */
export async function askList(dialogs: Dialogs, choices: ListChoices, { names, inProject }: { names: Names; inProject: boolean }): Promise<ListChoices | null> {
  const settings = settingsOfList(choices, names, inProject);
  const titled = ({ title, now }: ListSetting): string => (now ? `${title}: ${now}` : title);
  const picked = await dialogs.pick({ title: 'Filter & view', choices: settings.map((setting) => ({ id: setting.title, title: titled(setting) })) });
  return (await settings.find((setting) => setting.title === picked)?.ask(dialogs)) ?? null;
}
