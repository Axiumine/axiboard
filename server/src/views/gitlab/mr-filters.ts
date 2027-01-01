// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter menus of the list of merge requests: Author, Assignee, Reviewer, Labels, Milestone, Target branch, Draft
// and Sort, each choosing from what the project has, and Clear filters.
import { anyOn, cleared, DRAFTS, FILTER_NAMES, milestoneChoices, peopleChoices, SORTS, targetChoices, type FilterChoice, type FilterKey, type Filters } from '@axiboard/shared/gitlab-mr-filters';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { pickMany } from '../forges/dialogs';
import type { GitlabContext } from './gitlab-data';
import { candidates, offeredOf, withHeld } from './mr-sides';

const pairs = (list: readonly (readonly [string, string])[]): FilterChoice[] => list.map(([value, label]) => ({ value, label }));

const titles = async (context: GitlabContext, kind: 'users' | 'milestones' | 'branches'): Promise<string[]> => (await candidates(context, kind)).map((choice) => choice.title);

/** What the menu of one filter offers. */
async function choicesOf(context: GitlabContext, filters: Filters, key: Exclude<FilterKey, 'labels'>): Promise<FilterChoice[]> {
  if (key === 'sort') return pairs(SORTS);
  if (key === 'draft') return pairs(DRAFTS);
  if (key === 'milestone') return milestoneChoices(filters.milestone, await titles(context, 'milestones'));
  if (key === 'target') return targetChoices(filters.target, await titles(context, 'branches'));
  return peopleChoices(key, filters[key], await titles(context, 'users'));
}

async function chooseLabels(context: GitlabContext, filters: Filters): Promise<Filters | null> {
  const offered = await offeredOf(context, 'labels', 'Labels');
  if (!offered) return null;
  const held = filters.labels.map((name) => ({ id: name, title: name }));
  const chosen = await pickMany(context.dialogs, 'Labels', withHeld(offered, held), filters.labels);
  return chosen ? { ...filters, labels: [...chosen] } : null;
}

async function chooseValue(context: GitlabContext, filters: Filters, [key, label]: readonly [FilterKey, string]): Promise<Filters | null> {
  if (key === 'labels') return chooseLabels(context, filters);
  const choices = await choicesOf(context, filters, key);
  const chosen = await context.dialogs.pick({ title: label, choices: choices.map(({ value, label: title }) => ({ id: value, title: plainText(title) })), initial: filters[key] });
  if (chosen === null) return null;
  if (key !== 'draft') return { ...filters, [key]: chosen };
  // The menu of Draft gives one of its three words.
  return { ...filters, draft: chosen === 'yes' || chosen === 'no' ? chosen : '' };
}

/** The filters with one changed, or all cleared; null when nothing was chosen. */
export async function chooseFilter(context: GitlabContext, filters: Filters): Promise<Filters | null> {
  const clear = anyOn(filters) ? [{ id: 'clear', title: 'Clear filters' }] : [];
  const chosen = await context.dialogs.pick({ title: 'Filters', choices: [...FILTER_NAMES.map(([id, title]) => ({ id, title })), ...clear] });
  if (chosen === 'clear') return cleared(filters);
  const filter = FILTER_NAMES.find(([key]) => key === chosen);
  if (!filter) return null;
  try {
    return await chooseValue(context, filters, filter);
  } catch (error) {
    context.dialogs.notice(messageOf(error), 'error');
    return null;
  }
}
