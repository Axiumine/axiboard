// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters over the lists of issues, as the desktop's menus: GitHub's edit the text of its search, GitLab's a filter
// with a field for each thing.
import type { ForgeFilter } from '@/components/forges/ForgeFilters';
import type { ChoiceKind, ChoiceSource } from '@/forges/choices';
import { anyOfScopes, CONFIDENTIAL_CHOICES, DEFAULT_SORT as GITLAB_SORT, FILTERS as GITLAB_FILTERS, FILTER_CHOICES as GITLAB_CHOICES, filterOn, SORTS as GITLAB_SORTS, type FilterKey as GitlabKey, type GitlabIssueFilter } from '@axiboard/shared/gitlab-issue-filter';
import { FILTER_CHOICES, FILTERS, filterValues, sortOf, SORTS, stateOf, withFilter, withSort, withState, withValues, type FilterKey } from '@axiboard/shared/issue-query';
import type { IssueState } from './model';

const KINDS: Record<'author' | 'assignee' | 'label' | 'milestone', ChoiceKind> = { author: 'users', assignee: 'users', label: 'labels', milestone: 'milestones' };
const sortChoices = (sorts: readonly { key: string; label: string }[]) => sorts.map(({ key, label }) => ({ value: key, label }));

/** The filters of GitHub's issues, each an edit of the search's text. */
export function githubFilters(query: string, source: ChoiceSource, onQuery: (query: string) => void): ForgeFilter[] {
  const more: Record<FilterKey, () => Pick<ForgeFilter, 'choices' | 'from' | 'isMany' | 'value' | 'onChange'>> = {
    author: () => one('author'),
    assignee: () => one('assignee'),
    milestone: () => one('milestone'),
    label: () => ({ choices: [], from: { source, kind: 'labels' }, isMany: true, value: filterValues(query, 'label'), onChange: (names) => onQuery(withValues(query, 'label', names)) }),
    sort: () => ({ choices: sortChoices(SORTS), value: [sortOf(query)], onChange: ([sort]) => onQuery(withSort(query, sort)) }),
  };
  const one = (key: 'author' | 'assignee' | 'milestone') => ({ choices: FILTER_CHOICES[key], from: { source, kind: KINDS[key] }, value: filterValues(query, key).slice(0, 1), onChange: ([value = '']: string[]) => onQuery(withFilter(query, key, value)) });
  return FILTERS.map(([key, label]) => ({ key, label, isOn: filterValues(query, key).length > 0, ...more[key]() }));
}

const STATES = { opened: 'open', closed: 'closed', all: null } as const satisfies Record<IssueState, 'open' | 'closed' | null>;

/** The state GitHub's search asks for, as the chips over the list name it. */
export function githubState(query: string): IssueState {
  const state = stateOf(query);
  return state === 'open' ? 'opened' : (state ?? 'all');
}

export const withGithubState = (query: string, state: IssueState): string => withState(query, STATES[state]);

/** The filters of GitLab's issues. */
export function gitlabFilters(filter: GitlabIssueFilter, source: ChoiceSource, onFilter: (filter: GitlabIssueFilter) => void): ForgeFilter[] {
  const set = (change: Partial<GitlabIssueFilter>) => onFilter({ ...filter, ...change });
  const one = (key: 'author' | 'assignee' | 'milestone') => ({ choices: GITLAB_CHOICES[key], from: { source, kind: KINDS[key] }, value: [filter[key]].filter(Boolean), onChange: ([value = '']: string[]) => set({ [key]: value }) });
  const more: Record<GitlabKey, () => Pick<ForgeFilter, 'choices' | 'from' | 'moreOf' | 'isMany' | 'value' | 'onChange'>> = {
    author: () => one('author'),
    assignee: () => one('assignee'),
    milestone: () => one('milestone'),
    label: () => ({ choices: [], from: { source, kind: 'labels' }, moreOf: anyOfScopes, isMany: true, value: filter.labels, onChange: (labels) => set({ labels }) }),
    confidential: () => ({ choices: CONFIDENTIAL_CHOICES, value: [filter.confidential], onChange: ([value]) => set({ confidential: CONFIDENTIAL_CHOICES.find((choice) => choice.value === value)?.value ?? 'any' }) }),
    sort: () => ({ choices: sortChoices(GITLAB_SORTS), value: [filter.sort], onChange: ([sort = GITLAB_SORT]) => set({ sort }) }),
  };
  return GITLAB_FILTERS.map(([key, label]) => ({ key, label, isOn: filterOn(filter, key), ...more[key]() }));
}
