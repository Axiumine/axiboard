// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter menus of the list: Author, Assignee, Reviewer, Labels, Milestone, Target branch, Draft and Sort. Each one
// changes a filter of the controller, and the list is read for the new filters.
import { showContextMenu } from '../../../ui/context-menu';
import type { MenuEntry } from '../../../ui/context-menu';
import { PICONS } from '../../../ui/icons';
import type { MrsController } from './controller';
import { DRAFTS, SORTS } from './filters';
import type { FilterKey } from './filters';
import { candidates, pickLabels } from './pickers';

const check = (on: boolean): string => (on ? PICONS.check(13) : '');

type Choice = { value: string; label: string };

/** A menu of one value of a filter (or none): the current one ticked, a choice sets it. */
function choose(ctl: MrsController, key: 'author' | 'assignee' | 'reviewer' | 'milestone' | 'target' | 'draft' | 'sort', choices: Choice[], anchor: Element): void {
  const current = ctl.data.filters[key];
  const items: MenuEntry[] = choices.map((choice) => ({ label: choice.label, icon: check(choice.value === current), onClick: () => ctl.setFilters({ [key]: choice.value }) }));
  showContextMenu(items, { anchor });
}

/** What a menu offers besides the project's own: "any", and the one the filter holds now when the first page of choices lacks it. */
const withCurrent = (current: string, names: string[], first: Choice[]): Choice[] => [...first, ...(current && !names.includes(current) && current !== 'None' ? [{ value: current, label: current }] : [])];

const NOBODY: Record<'assignee' | 'reviewer', string> = { assignee: 'Assigned to nobody', reviewer: 'Asked of nobody' };

async function openPeople(ctl: MrsController, key: 'author' | 'assignee' | 'reviewer', anchor: Element): Promise<void> {
  const result = await candidates(ctl, 'users', null);
  if (!result.ok) {
    ctl.notice({ kind: 'error', text: result.error || 'The people could not be read.' });
    return;
  }
  const names = (result.items ?? []).map((item) => String(item.username));
  const nobody = key === 'author' ? [] : [{ value: 'None', label: NOBODY[key] }];
  choose(ctl, key, [...withCurrent(ctl.data.filters[key], names, [{ value: '', label: `Any ${key}` }, ...nobody]), ...names.map((name) => ({ value: name, label: name }))], anchor);
}

async function openMilestones(ctl: MrsController, anchor: Element): Promise<void> {
  const result = await candidates(ctl, 'milestones', null);
  if (!result.ok) {
    ctl.notice({ kind: 'error', text: result.error || 'The milestones could not be read.' });
    return;
  }
  const titles = (result.items ?? []).map((item) => String(item.title));
  choose(
    ctl,
    'milestone',
    [
      ...withCurrent(ctl.data.filters.milestone, titles, [
        { value: '', label: 'Any milestone' },
        { value: 'None', label: 'No milestone' },
      ]),
      ...titles.map((title) => ({ value: title, label: title })),
    ],
    anchor,
  );
}

async function openBranches(ctl: MrsController, anchor: Element): Promise<void> {
  const result = await candidates(ctl, 'branches', null);
  if (!result.ok) {
    ctl.notice({ kind: 'error', text: result.error || 'The branches could not be read.' });
    return;
  }
  const names = (result.items ?? []).map((item) => String(item.name));
  choose(ctl, 'target', [...withCurrent(ctl.data.filters.target, names, [{ value: '', label: 'Any target branch' }]), ...names.map((name) => ({ value: name, label: name }))], anchor);
}

/** The labels in the Pull Requests' popover, the ones the filter names ticked. */
function openLabels(ctl: MrsController, anchor: HTMLElement): void {
  pickLabels({
    ctl,
    anchor,
    current: ctl.data.filters.labels.map((name) => ({ name, color: '', description: '' })),
    done: (chosen) => {
      ctl.setFilters({ labels: chosen.map((label) => label.name) });
    },
  });
}

export function openFilter(ctl: MrsController, key: FilterKey, anchor: HTMLElement): void {
  if (key === 'sort')
    choose(
      ctl,
      'sort',
      SORTS.map(([value, label]) => ({ value, label })),
      anchor,
    );
  else if (key === 'draft')
    choose(
      ctl,
      'draft',
      DRAFTS.map(([value, label]) => ({ value, label })),
      anchor,
    );
  else if (key === 'labels') openLabels(ctl, anchor);
  else if (key === 'milestone') void openMilestones(ctl, anchor);
  else if (key === 'target') void openBranches(ctl, anchor);
  else void openPeople(ctl, key, anchor);
}
