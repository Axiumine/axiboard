// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import type { ForgeFilter } from '@/components/forges/ForgeFilters';
import type { ChoiceSource } from '@/forges/choices';
import { emptyFilters, type Filters } from '@axiboard/shared/gitlab-mr-filter';
import { mrFilters, pipelineFields, pipelineFilters } from '../filters';
import { NO_PIPELINE_FILTERS, type PipelineFilters } from '../model';

jest.mock('@/forges/choices', () => ({}));

const source = { service: 'gitlab-mr', ref: { projectId: 'p', folder: '/code/widgets', remote: undefined } } as ChoiceSource;
const pick = (filters: readonly ForgeFilter[], key: string): ForgeFilter => filters.find((filter) => filter.key === key)!;
const isOn = (filters: readonly ForgeFilter[]) => filters.filter((filter) => filter.isOn).map((filter) => filter.key);

describe('the filters of the merge requests', () => {
  const filters: Filters = { ...emptyFilters(), author: 'ann', draft: 'yes', labels: ['bug'] };
  const changed = (key: string, value: string[]): Filters => {
    let next = filters;
    pick(
      mrFilters(filters, source, (given) => (next = given)),
      key,
    ).onChange(value);
    return next;
  };

  it('change one thing each', () => {
    expect(changed('author', [])).toEqual({ ...filters, author: '' });
    expect(changed('reviewer', ['None'])).toEqual({ ...filters, reviewer: 'None' });
    expect(changed('target', ['main'])).toEqual({ ...filters, target: 'main' });
    expect(changed('labels', [])).toEqual({ ...filters, labels: [] });
    expect(changed('draft', ['no'])).toEqual({ ...filters, draft: 'no' });
    expect(changed('draft', [])).toEqual({ ...filters, draft: '' });
    expect(changed('sort', ['updated-asc'])).toEqual({ ...filters, sort: 'updated-asc' });
  });

  it('say what they hold, which are on, and where their choices come from', () => {
    const shown = mrFilters(filters, source, () => {});
    expect(shown.map((filter) => filter.label)).toEqual(['Author', 'Assignee', 'Reviewer', 'Labels', 'Milestone', 'Target branch', 'Draft', 'Sort']);
    expect(isOn(shown)).toEqual(['author', 'labels', 'draft']);
    expect(['assignee', 'milestone', 'target', 'draft'].map((key) => pick(shown, key).from?.kind)).toEqual(['users', 'milestones', 'branches', undefined]);
    expect([pick(shown, 'author').value, pick(shown, 'assignee').value, pick(shown, 'sort').value]).toEqual([['ann'], [], ['created-desc']]);
  });
});

describe('the filters of the pipelines', () => {
  it('are two lists and two fields', () => {
    const seen: PipelineFilters[] = [];
    const on = (given: PipelineFilters) => seen.push(given);
    const lists = pipelineFilters({ ...NO_PIPELINE_FILTERS, status: 'failed' }, on);
    expect(isOn(lists)).toEqual(['status']);
    expect(
      pick(lists, 'source')
        .choices.slice(0, 3)
        .map((choice) => choice.label),
    ).toEqual(['Any source', 'Push', 'Merge request']);
    pick(lists, 'status').onChange([]);
    pick(lists, 'source').onChange(['push']);
    const [ref, username] = pipelineFields({ ...NO_PIPELINE_FILTERS, ref: 'main' }, on);
    expect([ref?.text, username?.text]).toEqual(['main', '']);
    ref?.onSearch('v1');
    username?.onSearch('ann');
    expect(seen).toEqual([NO_PIPELINE_FILTERS, { ...NO_PIPELINE_FILTERS, status: 'failed', source: 'push' }, { ...NO_PIPELINE_FILTERS, ref: 'v1' }, { ...NO_PIPELINE_FILTERS, ref: 'main', username: 'ann' }]);
  });
});
