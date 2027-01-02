// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import type { ForgeFilter } from '@/components/forges/ForgeFilters';
import type { ChoiceSource } from '@/forges/choices';
import { defaultFilter, type GitlabIssueFilter } from '@axiboard/shared/gitlab-issue-filter';
import { githubFilters, githubState, gitlabFilters, withGithubState } from '../filters';

jest.mock('@/forges/choices', () => ({}));

const source = { service: 'github', ref: { projectId: 'p', folder: '/code/widgets', remote: undefined } } as ChoiceSource;
const pick = (filters: readonly ForgeFilter[], key: string): ForgeFilter => filters.find((filter) => filter.key === key)!;
const isOn = (filters: readonly ForgeFilter[]) => filters.filter((filter) => filter.isOn).map((filter) => filter.key);

describe("the filters of GitHub's issues", () => {
  const edited = (query: string, key: string, value: string[]): string => {
    let next = '';
    pick(
      githubFilters(query, source, (text) => (next = text)),
      key,
    ).onChange(value);
    return next;
  };

  it('edit the text of the search', () => {
    expect(edited('is:open', 'author', ['ann'])).toBe('is:open author:ann');
    expect(edited('is:open author:ann', 'author', [])).toBe('is:open');
    expect(edited('is:open assignee:ann', 'assignee', ['none'])).toBe('is:open no:assignee');
    expect(edited('is:open no:milestone', 'milestone', ['v 2'])).toBe('is:open milestone:"v 2"');
    expect(edited('is:open label:bug', 'label', ['bug', 'good first issue'])).toBe('is:open label:bug label:"good first issue"');
    expect(edited('is:open', 'sort', ['updated-desc'])).toBe('is:open sort:updated-desc');
    expect(edited('is:open sort:updated-desc', 'sort', ['created-desc'])).toBe('is:open');
  });

  it('say what they hold and which are on', () => {
    const filters = githubFilters('is:open no:assignee label:bug sort:updated-asc', source, () => {});
    expect(filters.map((filter) => filter.label)).toEqual(['Author', 'Labels', 'Milestones', 'Assignees', 'Sort']);
    expect(isOn(filters)).toEqual(['label', 'assignee', 'sort']);
    expect([pick(filters, 'assignee').value, pick(filters, 'author').value, pick(filters, 'sort').value]).toEqual([['none'], [], ['updated-asc']]);
    expect(pick(filters, 'milestone').from).toEqual({ source, kind: 'milestones' });
  });

  it('have the state as the chips name it', () => {
    expect(['is:open', 'is:closed author:ann', 'author:ann'].map(githubState)).toEqual(['opened', 'closed', 'all']);
    expect((['opened', 'closed', 'all'] as const).map((state) => withGithubState('is:open author:ann', state))).toEqual(['is:open author:ann', 'is:closed author:ann', 'author:ann']);
  });
});

describe("the filters of GitLab's issues", () => {
  const filter: GitlabIssueFilter = { ...defaultFilter(), author: 'ann' };
  const changed = (key: string, value: string[]): Partial<GitlabIssueFilter> => {
    let next = filter;
    pick(
      gitlabFilters(filter, source, (given) => (next = given)),
      key,
    ).onChange(value);
    return Object.fromEntries(Object.entries(next).filter(([field, held]) => held !== filter[field as keyof GitlabIssueFilter]));
  };

  it('change one thing each, and nothing chosen is any', () => {
    expect(changed('author', [])).toEqual({ author: '' });
    expect(changed('assignee', ['None'])).toEqual({ assignee: 'None' });
    expect(changed('milestone', ['v2'])).toEqual({ milestone: 'v2' });
    expect(changed('label', ['bug'])).toEqual({ labels: ['bug'] });
    expect(changed('confidential', ['only'])).toEqual({ confidential: 'only' });
    expect(changed('confidential', ['bogus'])).toEqual({});
    expect(changed('sort', ['title-asc'])).toEqual({ sort: 'title-asc' });
    expect(changed('sort', [])).toEqual({});
  });

  it('say which are on', () => {
    expect(isOn(gitlabFilters(filter, source, () => {}))).toEqual(['author']);
    expect(
      pick(
        gitlabFilters(filter, source, () => {}),
        'author',
      ).value,
    ).toEqual(['ann']);
    expect(gitlabFilters(filter, source, () => {}).map((item) => item.label)).toEqual(['Author', 'Labels', 'Milestones', 'Assignees', 'Confidential', 'Sort']);
  });
});
