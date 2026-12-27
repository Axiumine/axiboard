// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter menus of the list: each one reads the project's own choices, ticks the one held, and a choice changes a filter.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('../../pull-requests/side-picker', () => ({ openPrSidePicker: vi.fn(), closeOpenSidePicker: vi.fn(() => false) }));

import { showContextMenu } from '../../../ui/context-menu';
import { openPrSidePicker } from '../../pull-requests/side-picker';
import type { SidePickerOptions } from '../../pull-requests/side-picker';
import { flush, makeCtl, menuOf, menuText, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import type { MrsController } from './controller';
import { openFilter } from './filter-menus';
import { unchecked } from '../../../../../testing/stand-in';
import type { MockInstance } from 'vitest';

const menuMock = vi.mocked(showContextMenu);

let world: World;
let ctl: MrsController;
let setFilters: MockInstance<MrsController['setFilters']>;
beforeEach(() => {
  world = setUpWorld();
  vi.mocked(showContextMenu).mockReset();
  ctl = makeCtl().ctl;
  setFilters = vi.spyOn(ctl, 'setFilters').mockImplementation(() => {});
});
afterEach(tearDownWorld);

const anchor = (): HTMLButtonElement => document.createElement('button');
const labels = (): string[] => menuOf(menuMock).map(menuText);
const ticked = (): string[] =>
  menuOf(menuMock)
    .filter((item) => item.icon)
    .map((item) => item.label ?? '');
const choose = (label: string): void => {
  menuOf(menuMock)
    .find((item) => item.label === label)
    ?.onClick?.();
};

describe('static menus', () => {
  test('Sort offers the sorts, the current ticked, and a choice sets it', () => {
    ctl.data.filters.sort = 'created-asc';
    openFilter(ctl, 'sort', anchor());
    expect(labels()).toEqual(['Newest', 'Oldest', 'Recently updated', 'Least recently updated']);
    expect(ticked()).toEqual(['Oldest']);
    choose('Recently updated');
    expect(setFilters).toHaveBeenCalledWith({ sort: 'updated-desc' });
  });

  test('Draft offers drafts, ready ones and both', () => {
    openFilter(ctl, 'draft', anchor());
    expect(labels()).toEqual(['Drafts and ready', 'Drafts only', 'Ready only']);
    expect(ticked()).toEqual(['Drafts and ready']);
    choose('Drafts only');
    expect(setFilters).toHaveBeenCalledWith({ draft: 'yes' });
  });
});

describe('people', () => {
  const users = [{ username: 'ann' }, { username: 'bob' }];

  test('Author lists the people, "any" first, with no "nobody"', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: users });
    openFilter(ctl, 'author', anchor());
    await flush();
    expect(labels()).toEqual(['Any author', 'ann', 'bob']);
    choose('bob');
    expect(setFilters).toHaveBeenCalledWith({ author: 'bob' });
    choose('Any author');
    expect(setFilters).toHaveBeenLastCalledWith({ author: '' });
  });

  test('Assignee and Reviewer add the choice of nobody, and keep the one held when the first page lacks it', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: users });
    ctl.data.filters.assignee = 'None';
    openFilter(ctl, 'assignee', anchor());
    await flush();
    expect(labels()).toEqual(['Any assignee', 'Assigned to nobody', 'ann', 'bob']);
    expect(ticked()).toEqual(['Assigned to nobody']);
    ctl.data.filters.reviewer = 'zed';
    openFilter(ctl, 'reviewer', anchor());
    await flush();
    expect(labels()).toEqual(['Any reviewer', 'Asked of nobody', 'zed', 'ann', 'bob']);
    expect(ticked()).toEqual(['zed']);
  });

  test('people that cannot be read are said over the view, in words', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: false });
    openFilter(ctl, 'author', anchor());
    await flush();
    expect(menuMock).not.toHaveBeenCalled();
    expect(ctl.data.notice).toEqual({ kind: 'error', text: 'The people could not be read.' });
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ error: 'Nope' });
    openFilter(ctl, 'author', anchor());
    await flush();
    expect(ctl.data.notice?.text).toBe('Nope');
  });

  test('a missing list is an empty one', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true });
    openFilter(ctl, 'author', anchor());
    await flush();
    expect(labels()).toEqual(['Any author']);
  });
});

describe('milestones and branches', () => {
  test('Milestone offers any, none, the active ones and the one held', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: [{ title: '1.0' }, { title: '2.0' }] });
    ctl.data.filters.milestone = 'old';
    openFilter(ctl, 'milestone', anchor());
    await flush();
    expect(labels()).toEqual(['Any milestone', 'No milestone', 'old', '1.0', '2.0']);
    choose('No milestone');
    expect(setFilters).toHaveBeenCalledWith({ milestone: 'None' });
    ctl.data.filters.milestone = 'None';
    openFilter(ctl, 'milestone', anchor());
    await flush();
    expect(labels()).toEqual(['Any milestone', 'No milestone', '1.0', '2.0']);
    ctl.data.filters.milestone = '1.0';
    openFilter(ctl, 'milestone', anchor());
    await flush();
    expect(ticked()).toEqual(['1.0']);
  });

  test('Target branch offers any and the branches', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: [{ name: 'main' }, { name: 'dev' }] });
    openFilter(ctl, 'target', anchor());
    await flush();
    expect(labels()).toEqual(['Any target branch', 'main', 'dev']);
    choose('dev');
    expect(setFilters).toHaveBeenCalledWith({ target: 'dev' });
  });

  test('what cannot be read, or is missing, is said or empty', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: false });
    openFilter(ctl, 'milestone', anchor());
    await flush();
    expect(ctl.data.notice?.text).toBe('The milestones could not be read.');
    openFilter(ctl, 'target', anchor());
    await flush();
    expect(ctl.data.notice?.text).toBe('The branches could not be read.');
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ error: 'Nope' });
    openFilter(ctl, 'target', anchor());
    await flush();
    expect(ctl.data.notice?.text).toBe('Nope');
    openFilter(ctl, 'milestone', anchor());
    await flush();
    expect(ctl.data.notice?.text).toBe('Nope');
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true });
    openFilter(ctl, 'milestone', anchor());
    openFilter(ctl, 'target', anchor());
    await flush();
    expect(labels()).toEqual(['Any target branch']);
  });
});

describe('labels', () => {
  test('open the popover with the ones named ticked; closing it sets them', () => {
    ctl.data.filters.labels = ['bug'];
    openFilter(ctl, 'labels', anchor());
    const options = unchecked<SidePickerOptions>(vi.mocked(openPrSidePicker).mock.lastCall?.[0]);
    expect([...options.current.keys()]).toEqual(['bug']);
    options.onClose(new Set(['bug']));
    expect(setFilters).toHaveBeenCalledWith({ labels: ['bug'] });
    options.onClose(new Set());
    expect(setFilters).toHaveBeenLastCalledWith({ labels: [] });
  });
});
