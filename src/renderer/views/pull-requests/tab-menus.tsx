// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus over the Pull Requests list: the states filter, People, Prompt and
// the Remote choice of several repositories. tab.tsx gives them out.
import { present } from '../../../common/present';
import { closeCheckMenu, openCheckMenu } from './check-menu';
import type { Icons } from './commits-checks-helpers';
import { PR_ICONS, prPageStates } from './list-helpers';
import { PR_PROMPTS, prPromptText, type PromptKind } from './search';
import { host } from './tab-host';
import { prEmptyPage, prPlural, prRepoState, prSelectedRepo, prShownRepos, type Pr, type PrEntry, type PrTabState, type Project } from './tab-model';
import { PrFilterMenu, PrPeopleMenu } from './tab-parts';
import { prLoadPage } from './tab-reading';
import { prMergeRepoViews, prMultiEntries, prMultiPromptText, prShownView } from './tab-views';

type MenuItem = Record<string, unknown>;

/** The preload's calls, which a test's page may lack. */
const bridge = (): Partial<Window['api']> | undefined => window.api;

function icon(name: string, size: number): string {
  const icons = host().page.PICONS() as Icons | undefined;
  return icons?.[name]?.(size) ?? '';
}

/** A repository's remotes, as far as it has any. */
const remotesOf = (data: Partial<PrEntry['data']>): NonNullable<PrEntry['data']['remotes']> => data.remotes || [];

export function prRemotesMenuItems(entries: PrEntry[], onPick: (path: string, remote: string) => void): MenuItem[] {
  const items: MenuItem[] = [];
  for (const entry of entries) {
    const remotes = remotesOf(entry.data);
    if (remotes.length < 2) continue;
    if (items.length) items.push({ sep: true });
    const current = entry.data.remote || present(remotes[0], 'remote').name;
    items.push({ head: entry.tag.name });
    for (const remote of remotes) {
      items.push({ label: `${remote.name} · ${remote.slug}`, icon: remote.name === current ? icon('check', 13) : '', onClick: () => onPick(entry.path, remote.name) });
    }
  }
  return items;
}

export function prCloseFilterMenu(): void {
  closeCheckMenu();
}

/**
 * A menu of checkboxes under `button` (the filter's, People's): `paint(menu)`
 * puts its contents in the element, a root of the caller's own. A second click
 * on the button, a click elsewhere or Escape closes it. Returns the menu, or
 * null when this click closed one.
 */
export function prOpenCheckMenu(button: HTMLElement, className: string, paint: (menu: HTMLElement) => void): HTMLElement | null {
  return openCheckMenu(button, className, null, paint);
}

export function prOpenFilterMenu(project: Project, state: PrTabState, body: HTMLElement, button: HTMLElement): void {
  openCheckMenu(button, '', <PrFilterMenu state={state} onSet={(filter) => prSetFilter(project, state, body, filter)} />);
}

/**
 * People: the authors of the pull requests the states filter shows, several
 * at once, the account's own first, each with how many it wrote. None chosen
 * is everyone.
 */
export function prOpenPeopleMenu(project: Project, state: PrTabState, body: HTMLElement, button: HTMLElement): void {
  // Several repositories: the authors of all of them.
  const datas = prShownRepos(state).map((repo) => prRepoState(project.id, state, repo.path));
  openCheckMenu(button, 'pr-people-menu', <PrPeopleMenu state={state} datas={datas} onSet={(people) => prSetPeople(project, state, body, people)} />);
}

export function prSetPeople(project: Project, state: PrTabState, body: HTMLElement, people: string[]): void {
  state.people = people;
  host().controller(body)?.touch('live');
  host().paintList(project, state, body);
}

/** Prompt: copy a prompt, in English, naming the pull requests shown right now (search.ts, prPromptText). */
export function prOpenPromptMenu(project: Project, state: PrTabState, button: HTMLElement): void {
  const repo = prSelectedRepo(state);
  if (!repo) return;
  const data = prRepoState(project.id, state, repo.path);
  // Several repositories: the pull requests shown, repository by repository, each prompt naming its own.
  const multi = prShownRepos(state).length > 1;
  const rows = multi ? prMergeRepoViews(prMultiEntries(project, state), state).rows : [];
  let shown: Pr[] = [];
  if (multi) shown = rows.map((row) => row.pr);
  else if (data.open) shown = prShownView(data, state).items;
  const promptText = (kind: PromptKind): string => (multi ? prMultiPromptText(kind, rows) : prPromptText(kind, shown, data.open?.repo));
  const what: Record<PromptKind, string> = { numbers: 'the numbers', titles: 'the numbers and titles' };
  host().page.showContextMenu(
    [
      { head: shown.length ? `${prPlural(shown.length, 'pull request')} shown` : 'No pull requests shown' },
      ...PR_PROMPTS.map(([kind, label]) => ({
        label,
        icon: PR_ICONS.prompt(13),
        disabled: !shown.length,
        onClick: () => {
          void bridge()?.writeClipboard?.(promptText(kind));
          host().setNotice(project, state, { kind: 'ok', text: `Copied a prompt with ${what[kind]} of ${prPlural(shown.length, 'pull request')}.` });
        },
      })),
    ],
    { anchor: button },
  );
}

export function prSetFilter(project: Project, state: PrTabState, body: HTMLElement, filter: string[]): void {
  state.filter = filter;
  host().controller(body)?.touch('live');
  const states = prPageStates(filter);
  for (const repo of prShownRepos(state)) {
    const data = prRepoState(project.id, state, repo.path);
    if (states.length && data.open && data.page.key !== states.join(',')) {
      data.page = prEmptyPage(states.join(','));
      void prLoadPage(project, state, repo.path);
    }
  }
  host().paintList(project, state, body);
}
