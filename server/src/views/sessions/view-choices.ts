// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Filter & view" of the Sessions list, as the desktop's: what to group and sort by, and what to leave out. The choices
// are the shared model's, kept for as long as the program runs, one set for each scope.
import { CLIS, CLI_LABELS, defaults, groupChoices, PERIODS, PIN_FILTERS, sortChoices, STATUS_FILTERS, type Cli, type SessionView } from '@axiboard/shared/session-view-model';
import type { Choice, Dialogs } from '../../ui/contract';

const kept = new Map<string, SessionView>();

/** The view of a scope: closed sessions show, unlike the desktop's sidebar, since this list is the only one there is. */
export function viewOf(scope: string): SessionView {
  return kept.get(scope) ?? { ...defaults(), includeClosed: true };
}

export function keepView(scope: string, view: SessionView): void {
  kept.set(scope, view);
}

export function forgetViews(): void {
  kept.clear();
}

const choicesOf = (list: readonly (readonly [string, string])[]): Choice[] => list.map(([id, title]) => ({ id, title }));

/** One setting of the view: what it is now, what it can be, and the view with another. */
interface Setting {
  readonly title: string;
  readonly now: string;
  readonly choices: readonly Choice[];
  readonly set: (view: SessionView, id: string) => SessionView;
}

const filtered = (view: SessionView, part: Partial<SessionView['filters']>): SessionView => ({ ...view, filters: { ...view.filters, ...part } });

const isCli = (id: string): id is Cli => CLIS.some((cli) => cli === id);

function sortSettings(view: SessionView, inProject: boolean): Setting[] {
  const groups = groupChoices(inProject, true);
  const sorts = sortChoices(inProject);
  return [
    { title: 'Group by', now: view.group.by, choices: choicesOf(groups), set: (was, id) => ({ ...was, group: { by: groups.find(([value]) => value === id)?.[0] ?? 'none' } }) },
    { title: 'Sort by', now: view.sort.by, choices: choicesOf(sorts), set: (was, id) => ({ ...was, sort: { ...was.sort, by: sorts.find(([value]) => value === id)?.[0] ?? 'activity' } }) },
    {
      title: 'Order',
      now: view.sort.dir,
      choices: [
        { id: 'desc', title: 'As it is' },
        { id: 'asc', title: 'Reversed' },
      ],
      set: (was, id) => ({ ...was, sort: { ...was.sort, dir: id === 'asc' ? 'asc' : 'desc' } }),
    },
  ];
}

/** Offered when a session of the list was run by an agent, or the list is filtered by one, so that it can be taken off. */
function agentSetting(filters: SessionView['filters'], agents: readonly Choice[]): Setting[] {
  if (!agents.length && !filters.agent) return [];
  const set = (was: SessionView, id: string): SessionView => {
    const filters = { ...was.filters };
    if (id) filters.agent = id;
    else delete filters.agent;
    return { ...was, filters };
  };
  return [{ title: 'Agent', now: filters.agent ?? '', choices: [{ id: '', title: 'All agents' }, ...agents], set }];
}

/** The agents that ran one of the sessions, by name. */
export function agentChoices(sessions: readonly { agentId?: string; agentName?: string }[]): Choice[] {
  const named = new Map(sessions.flatMap((session) => (session.agentId ? [[session.agentId, session.agentName || 'Agent'] as const] : [])));
  return [...named].map(([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title));
}

function filterSettings({ filters }: SessionView, agents: readonly Choice[]): Setting[] {
  return [
    ...agentSetting(filters, agents),
    { title: 'Status', now: filters.status, choices: choicesOf(STATUS_FILTERS), set: (was, id) => filtered(was, { status: STATUS_FILTERS.find(([value]) => value === id)?.[0] ?? 'all' }) },
    { title: 'Pinned', now: filters.pinned, choices: choicesOf(PIN_FILTERS), set: (was, id) => filtered(was, { pinned: PIN_FILTERS.find(([value]) => value === id)?.[0] ?? 'all' }) },
    { title: 'Period', now: filters.period, choices: choicesOf(PERIODS), set: (was, id) => filtered(was, { period: PERIODS.find(([value]) => value === id)?.[0] ?? 'any' }) },
    { title: 'CLI', now: filters.clis[0] ?? 'all', choices: [{ id: 'all', title: 'All CLIs' }, ...CLIS.map((cli) => ({ id: cli, title: CLI_LABELS[cli] }))], set: (was, id) => filtered(was, { clis: isCli(id) ? [id] : [] }) },
  ];
}

const shown = [
  { id: 'show', title: 'Shown' },
  { id: 'hide', title: 'Hidden' },
];

function showSettings(view: SessionView): Setting[] {
  return [
    { title: 'Closed sessions', now: view.includeClosed ? 'show' : 'hide', choices: shown, set: (was, id) => ({ ...was, includeClosed: id === 'show' }) },
    { title: 'Archived sessions', now: view.showArchived ? 'show' : 'hide', choices: shown, set: (was, id) => ({ ...was, showArchived: id === 'show' }) },
  ];
}

export const settingsOf = (view: SessionView, inProject: boolean, agents: readonly Choice[] = []): Setting[] => [...sortSettings(view, inProject), ...filterSettings(view, agents), ...showSettings(view)];

/** Asks which setting, then which value; null when the user leaves it. */
export async function askView(dialogs: Dialogs, view: SessionView, inProject: boolean, agents: readonly Choice[] = []): Promise<SessionView | null> {
  const settings = settingsOf(view, inProject, agents);
  const current = (setting: Setting): string => setting.choices.find((choice) => choice.id === setting.now)?.title ?? setting.now;
  const picked = await dialogs.pick({ title: 'Filter & view', choices: settings.map((setting) => ({ id: setting.title, title: `${setting.title}: ${current(setting)}` })) });
  const setting = settings.find((one) => one.title === picked);
  if (!setting) return null;
  const value = await dialogs.pick({ title: setting.title, choices: setting.choices, initial: setting.now });
  return value === null ? null : setting.set(view, value);
}
