// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter menus of the list: what each offers, what is ticked, and the filter each choice makes, against a canned
// window.api, a real controller and stand-ins for the menu and the labels' popover.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('../../pull-requests/side-picker', () => ({ openPrSidePicker: vi.fn(), closeOpenSidePicker: vi.fn() }));

import { defaultFilter } from '../../../../../shared/src/gitlab-issue-filter';
import { flush, makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { World } from '../../../../../testing/gitlab-issues-kit';
import { showContextMenu } from '../../../ui/context-menu';
import { PICONS } from '../../../ui/icons';
import { closeOpenSidePicker, openPrSidePicker } from '../../pull-requests/side-picker';
import type { SidePickerOptions } from '../../pull-requests/side-picker';
import type { IssuesController } from './controller';
import { openFilter } from './filters';
import { filterOn, type FilterKey } from '../../../../../shared/src/gitlab-issue-filter';
import { unchecked } from '../../../../../testing/stand-in';

const menuMock = vi.mocked(showContextMenu);
const pickerMock = vi.mocked(openPrSidePicker);
const TICK = PICONS.check(13);

let world: World;
let ctl: IssuesController;
beforeEach(() => {
  vi.resetAllMocks();
  world = setUpWorld();
  vi.mocked(closeOpenSidePicker).mockReturnValue(false);
  world.api.getGitlabIssueCandidates.mockImplementation((_id: unknown, _path: unknown, opts: unknown) => {
    const { kind } = unchecked<{ kind: string }>(opts);
    const items = {
      users: [
        { id: '10', login: 'ann' },
        { id: '20', login: 'bob' },
      ],
      milestones: [
        { id: '5', number: 1, title: 'v1' },
        { id: '6', number: 2, title: 'v 2' },
      ],
      labels: [{ id: 'bug', name: 'bug' }],
    }[kind];
    return Promise.resolve({ ok: true, items });
  });
  ctl = makeCtl();
});
afterEach(tearDownWorld);

interface Row {
  label?: string;
  head?: string;
  icon?: string;
  onClick?: () => void;
}
const rows = (): Row[] => unchecked<Row[]>(menuMock.mock.lastCall?.[0]);
const labelsOf = (): (string | undefined)[] => rows().map((row) => row.head ?? row.label);
const ticked = (): (string | undefined)[] =>
  rows()
    .filter((row) => row.icon === TICK)
    .map((row) => row.label);
const choose = (label: string): void => {
  rows()
    .find((row) => row.label === label)
    ?.onClick?.();
};
const filter = (): ReturnType<typeof defaultFilter> => ctl.data.filter;

async function open(key: FilterKey): Promise<void> {
  openFilter(ctl, key, document.createElement('button'));
  await flush();
}

test('a filter is on when it narrows by what its menu picks, or orders', () => {
  const base = defaultFilter();
  const on = (change: Partial<typeof base>, key: FilterKey): boolean => filterOn({ ...base, ...change }, key);
  expect([on({}, 'author'), on({}, 'assignee'), on({}, 'milestone'), on({}, 'label'), on({}, 'confidential'), on({}, 'sort')]).toEqual([false, false, false, false, false, false]);
  expect([on({ author: 'ann' }, 'author'), on({ assignee: 'None' }, 'assignee'), on({ milestone: 'v1' }, 'milestone'), on({ labels: ['a'] }, 'label'), on({ confidential: 'only' }, 'confidential'), on({ sort: 'title-asc' }, 'sort')]).toEqual([true, true, true, true, true, true]);
});

describe('the people menus', () => {
  test('author: any author and the people of the project, the current one ticked', async () => {
    ctl.data.filter = { ...defaultFilter(), author: 'bob' };
    await open('author');
    expect(labelsOf()).toEqual(['Any author', 'ann', 'bob']);
    expect(ticked()).toEqual(['bob']);
    choose('ann');
    expect(filter().author).toBe('ann');
    await flush();
    choose('Any author');
    expect(filter().author).toBe('');
  });

  test('assignee: anyone, nobody, somebody, and the people; a person the list does not hold stays in it', async () => {
    ctl.data.filter = { ...defaultFilter(), assignee: 'None' };
    await open('assignee');
    expect(labelsOf()).toEqual(['Any assignee', 'Assigned to nobody', 'Assigned to anyone', 'ann', 'bob']);
    expect(ticked()).toEqual(['Assigned to nobody']);
    choose('Assigned to anyone');
    expect(filter().assignee).toBe('Any');
    ctl.data.filter = { ...defaultFilter(), assignee: 'zed' };
    await open('assignee');
    expect(labelsOf()).toEqual(['Any assignee', 'zed', 'Assigned to nobody', 'Assigned to anyone', 'ann', 'bob']);
    expect(ticked()).toEqual(['zed']);
  });

  test('people that cannot be read are said over the view', async () => {
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: false });
    await open('author');
    expect(ctl.data.notice).toEqual({ kind: 'error', text: 'The people could not be read.' });
    world.api.getGitlabIssueCandidates.mockResolvedValue({ error: 'No' });
    await open('assignee');
    expect(ctl.data.notice?.text).toBe('No');
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true });
    await open('author');
    expect(labelsOf()).toEqual(['Any author']);
  });
});

describe('the milestone menu', () => {
  test('any, none, with one, and the milestones; the current one ticked, and kept when it is not listed', async () => {
    ctl.data.filter = { ...defaultFilter(), milestone: 'v 2' };
    await open('milestone');
    expect(labelsOf()).toEqual(['Any milestone', 'Issues with no milestone', 'Issues with a milestone', 'v1', 'v 2']);
    expect(ticked()).toEqual(['v 2']);
    choose('v1');
    expect(filter().milestone).toBe('v1');
    ctl.data.filter = { ...defaultFilter(), milestone: 'old' };
    await open('milestone');
    expect(labelsOf()[1]).toBe('old');
    choose('Issues with no milestone');
    expect(filter().milestone).toBe('None');
  });

  test('milestones that cannot be read are said over the view', async () => {
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: false });
    await open('milestone');
    expect(ctl.data.notice?.text).toBe('The milestones could not be read.');
    world.api.getGitlabIssueCandidates.mockResolvedValue({ error: 'No' });
    await open('milestone');
    expect(ctl.data.notice?.text).toBe('No');
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true });
    await open('milestone');
    expect(labelsOf()).toHaveLength(3);
  });
});

describe('the other menus', () => {
  test('labels: the popover opens with the ones the filter names, and closing it sets them', async () => {
    ctl.data.filter = { ...defaultFilter(), labels: ['bug', 'type::*'] };
    await open('label');
    const options = unchecked<SidePickerOptions>(pickerMock.mock.lastCall?.[0]);
    expect([...options.current.keys()]).toEqual(['bug', 'type::*']);
    options.onClose(new Set(['bug']));
    expect(filter().labels).toEqual(['bug']);
  });

  test('confidential: any, only, not', async () => {
    await open('confidential');
    expect(labelsOf()).toEqual(['Any issue', 'Confidential issues', 'Issues that are not confidential']);
    expect(ticked()).toEqual(['Any issue']);
    choose('Confidential issues');
    expect(filter().confidential).toBe('only');
  });

  test('sort: the orders, the current one ticked', async () => {
    ctl.data.filter = { ...defaultFilter(), sort: 'title-asc' };
    await open('sort');
    expect(labelsOf()[0]).toBe('Sort by');
    expect(ticked()).toEqual(['Title']);
    choose('Newest');
    expect(filter().sort).toBe('created-desc');
  });
});
