// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters over the lists of merge requests and of pipelines, as the desktop's menus.
import type { ForgeFilter, ForgeSearch } from '@/components/forges/ForgeFilters';
import type { ChoiceKind, ChoiceSource } from '@/forges/choices';
import { DRAFTS, FILTER_CHOICES, FILTERS, isOn, SORTS, type FilterKey, type Filters } from '@axiboard/shared/gitlab-mr-filter';
import { PIPELINE_SOURCES, PIPELINE_STATUSES, sourceWords, statusWords, type PipelineFilters } from './model';

const KINDS = { author: 'users', assignee: 'users', reviewer: 'users', milestone: 'milestones', target: 'branches' } as const satisfies Partial<Record<FilterKey, ChoiceKind>>;
const choicesOf = (pairs: readonly (readonly [value: string, label: string])[]) => pairs.map(([value, label]) => ({ value, label }));

type Parts = Pick<ForgeFilter, 'choices' | 'from' | 'isMany' | 'value' | 'onChange'>;

/** The filters of the merge requests; what each holds is of the user names, the titles and the branches of the project. */
export function mrFilters(filters: Filters, source: ChoiceSource, onFilters: (filters: Filters) => void): ForgeFilter[] {
  const set = (change: Partial<Filters>) => onFilters({ ...filters, ...change });
  const partsOf = (key: FilterKey): Parts => {
    if (key === 'labels') return { choices: [], from: { source, kind: 'labels' }, isMany: true, value: filters.labels, onChange: (labels) => set({ labels }) };
    if (key === 'sort') return { choices: choicesOf(SORTS), value: [filters.sort], onChange: ([sort]) => set({ sort }) };
    if (key === 'draft') return { choices: choicesOf(DRAFTS), value: [filters.draft].filter(Boolean), onChange: ([value]) => set({ draft: DRAFTS.find(([draft]) => draft === value)?.[0] ?? '' }) };
    return { choices: FILTER_CHOICES[key], from: { source, kind: KINDS[key] }, value: [filters[key]].filter(Boolean), onChange: ([value = '']) => set({ [key]: value }) };
  };
  return FILTERS.map(([key, label]) => ({ key, label, isOn: isOn(filters, key), ...partsOf(key) }));
}

/** The filters of the pipelines that are chosen from a list: their state and what started them. */
export function pipelineFilters(filters: PipelineFilters, onFilters: (filters: PipelineFilters) => void): ForgeFilter[] {
  const one = (key: 'status' | 'source', label: string, any: string, values: readonly string[], words: (value: string) => string): ForgeFilter => ({
    key,
    label,
    isOn: !!filters[key],
    choices: [{ value: '', label: any }, ...values.map((value) => ({ value, label: words(value) }))],
    value: [filters[key]].filter(Boolean),
    onChange: ([value = '']) => onFilters({ ...filters, [key]: value }),
  });
  return [one('status', 'Status', 'Any status', PIPELINE_STATUSES, statusWords), one('source', 'Source', 'Any source', PIPELINE_SOURCES, sourceWords)];
}

/** The two that are typed: a tag is in no list, and neither is who left the project. */
export function pipelineFields(filters: PipelineFilters, onFilters: (filters: PipelineFilters) => void): ForgeSearch[] {
  return [
    { text: filters.ref, placeholder: 'Branch or tag', onSearch: (ref) => onFilters({ ...filters, ref }) },
    { text: filters.username, placeholder: 'Username', onSearch: (username) => onFilters({ ...filters, username }) },
  ];
}
