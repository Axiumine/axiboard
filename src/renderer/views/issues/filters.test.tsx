// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filter menus of the list: what each offers, what is ticked, and the query each choice writes, against a canned
// window.api, a real controller and stand-ins for the menu and the labels' popover.
// Run: npx vitest run src/renderer/views/issues/filters.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('../pull-requests/side-picker', () => ({ openPrSidePicker: vi.fn(), closeOpenSidePicker: vi.fn() }));

import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { closeOpenSidePicker, openPrSidePicker } from '../pull-requests/side-picker';
import type { PickItem, SidePickerOptions } from '../pull-requests/side-picker';
import { IssuesController } from './controller';
import { openFilter, stateTab } from './filters';
import { filterValues, type FilterKey } from '../../../../shared/src/issue-query';
import { resetIssuesTabState } from './model';
import { pageDeps } from './page-deps';
import { must } from '../../../../testing/must';
import type { MenuItem } from '../../ui/menu-model';

const untouched = { ...pageDeps };
const PATH = '/code/widgets';
const api = { getIssueCandidates: vi.fn(), getIssues: vi.fn() };
const menuMock = vi.mocked(showContextMenu);
const pickerMock = vi.mocked(openPrSidePicker);
const closeMock = vi.mocked(closeOpenSidePicker);
const TICK = PICONS.check(13);

const people: PickItem[] = [
  { id: 'U1', login: 'ann' },
  { id: 'U2', login: 'bob' },
];
const labels: PickItem[] = [
  { id: 'L1', name: 'bug', color: 'f00' },
  { id: 'L2', name: 'ui', color: '00f' },
];
const milestones = [
  { id: 'M1', number: 1, title: 'v1' },
  { id: 'M2', number: 2, title: 'v 2' },
];
let candidateItems: Record<string, unknown[] | undefined>;
let ctl: IssuesController;

beforeEach(() => {
  resetIssuesTabState();
  vi.resetAllMocks();
  Object.assign(window, { api: api });
  Object.assign(pageDeps, { savedRemote: () => null });
  candidateItems = { users: people, labels, milestones };
  api.getIssueCandidates.mockImplementation((_id: unknown, _path: unknown, opts: { kind: string }) => Promise.resolve({ ok: true, items: candidateItems[opts.kind] }));
  api.getIssues.mockResolvedValue({ ok: true, items: [] });
  closeMock.mockReturnValue(false);
  ctl = new IssuesController({ id: 'p1' });
});

afterEach(() => {
  Object.assign(pageDeps, untouched);
});

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const queryIs = (query: string): void => {
  ctl.repoData(PATH).query = query;
};
const query = (): string => ctl.repoData(PATH).query;

const rows = (): MenuItem[] => must(menuMock.mock.lastCall)[0].filter((row): row is MenuItem => !!row);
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

async function open(key: FilterKey): Promise<HTMLElement> {
  const anchor = document.createElement('button');
  openFilter(ctl, PATH, key, anchor);
  await flush();
  return anchor;
}

describe('filterValues', () => {
  test.each([
    ['author:ann', 'author', ['ann']],
    ['is:open label:bug label:"good first issue"', 'label', ['bug', 'good first issue']],
    ['milestone:v1', 'milestone', ['v1']],
    ['assignee:ann', 'assignee', ['ann']],
    ['is:open', 'author', []],
  ] as const)('%s gives the %s values %j', (text, key, expected) => {
    expect(filterValues(text, key)).toEqual(expected);
  });

  test('"nobody" is the value of no:assignee and no:milestone, after the named ones', () => {
    expect(filterValues('no:assignee', 'assignee')).toEqual(['none']);
    expect(filterValues('no:milestone', 'milestone')).toEqual(['none']);
    expect(filterValues('assignee:ann no:assignee', 'assignee')).toEqual(['ann', 'none']);
  });

  test('a "no:" of another qualifier is not this one\'s nobody', () => {
    expect(filterValues('no:milestone', 'assignee')).toEqual([]);
    expect(filterValues('no:assignee', 'milestone')).toEqual([]);
    expect(filterValues('no:author no:label', 'author')).toEqual([]);
    expect(filterValues('no:label', 'label')).toEqual([]);
  });

  test('the sort is its key, and nothing when it is the default one or unknown', () => {
    expect(filterValues('is:open sort:updated-asc', 'sort')).toEqual(['updated-asc']);
    expect(filterValues('is:open', 'sort')).toEqual([]);
    expect(filterValues('sort:created-desc', 'sort')).toEqual([]);
    expect(filterValues('sort:bogus', 'sort')).toEqual([]);
  });
});

describe('stateTab', () => {
  test('is the state the query names, or none', () => {
    expect(stateTab('is:open label:bug')).toBe('open');
    expect(stateTab('is:closed')).toBe('closed');
    expect(stateTab('label:bug')).toBeNull();
  });
});

describe('sort', () => {
  test('lists the sorts under a heading, at the button, with the current one ticked', async () => {
    queryIs('is:open sort:comments-desc');
    const anchor = await open('sort');
    expect(labelsOf()).toEqual(['Sort by', 'Newest', 'Oldest', 'Most commented', 'Least commented', 'Recently updated', 'Least recently updated']);
    expect(ticked()).toEqual(['Most commented']);
    expect(menuMock.mock.lastCall?.[1]).toEqual({ anchor });
    expect(api.getIssueCandidates).not.toHaveBeenCalled();
  });

  test('the newest is ticked when the query names no sort', async () => {
    await open('sort');
    expect(ticked()).toEqual(['Newest']);
  });

  test('a choice puts its sort in the query and reads the list', async () => {
    queryIs('is:open');
    await open('sort');
    choose('Oldest');
    expect(query()).toBe('is:open sort:created-asc');
    await flush();
    expect(api.getIssues).toHaveBeenCalledWith('p1', PATH, { query: 'is:open sort:created-asc' });
  });

  test('the default sort takes the qualifier out of the query', async () => {
    queryIs('is:open sort:created-asc label:bug');
    await open('sort');
    choose('Newest');
    expect(query()).toBe('is:open label:bug');
  });
});

describe('people: author and assignee', () => {
  test('the author menu has "Any author" and the people, asks for people, and ticks "Any author" when none is named', async () => {
    queryIs('is:open');
    const anchor = await open('author');
    expect(api.getIssueCandidates).toHaveBeenCalledWith('p1', PATH, { kind: 'users', query: null });
    expect(labelsOf()).toEqual(['Any author', 'ann', 'bob']);
    expect(ticked()).toEqual(['Any author']);
    expect(menuMock.mock.lastCall?.[1]).toEqual({ anchor });
  });

  test('the author named is ticked, and a choice replaces it', async () => {
    queryIs('is:open author:ann sort:updated-desc');
    await open('author');
    expect(ticked()).toEqual(['ann']);
    choose('bob');
    expect(query()).toBe('is:open sort:updated-desc author:bob');
  });

  test('"Any author" takes the qualifier out', async () => {
    queryIs('is:open author:ann');
    await open('author');
    choose('Any author');
    expect(query()).toBe('is:open');
  });

  test('a person the query names that the repository did not list is listed first, ticked', async () => {
    queryIs('is:open author:zed');
    await open('author');
    expect(labelsOf()).toEqual(['Any author', 'zed', 'ann', 'bob']);
    expect(ticked()).toEqual(['zed']);
  });

  test('the assignee menu adds "Assigned to nobody"', async () => {
    queryIs('is:open');
    await open('assignee');
    expect(labelsOf()).toEqual(['Any assignee', 'Assigned to nobody', 'ann', 'bob']);
    expect(ticked()).toEqual(['Any assignee']);
  });

  test('"Assigned to nobody" writes no:assignee, and is ticked when the query has it, not listed as a person', async () => {
    queryIs('is:open assignee:ann');
    await open('assignee');
    choose('Assigned to nobody');
    expect(query()).toBe('is:open no:assignee');
    await open('assignee');
    expect(labelsOf()).toEqual(['Any assignee', 'Assigned to nobody', 'ann', 'bob']);
    expect(ticked()).toEqual(['Assigned to nobody']);
  });

  test('a person replaces "nobody", and the other no: qualifiers stay', async () => {
    queryIs('is:open no:milestone no:assignee');
    await open('assignee');
    choose('ann');
    expect(query()).toBe('is:open no:milestone assignee:ann');
    choose('Any assignee');
    expect(query()).toBe('is:open no:milestone');
  });

  test('"nobody" keeps the other no: qualifiers too', async () => {
    queryIs('is:open no:milestone');
    await open('assignee');
    choose('Assigned to nobody');
    expect(query()).toBe('is:open no:milestone no:assignee');
  });

  test('an answer with no people offers only the ways to leave it open', async () => {
    candidateItems.users = undefined;
    await open('author');
    expect(labelsOf()).toEqual(['Any author']);
  });

  test.each(['author', 'assignee'] as const)('a read that failed is a line over the %s view, and no menu', async (key) => {
    api.getIssueCandidates.mockResolvedValueOnce({ error: 'No network' });
    await open(key);
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'No network' });
    api.getIssueCandidates.mockResolvedValueOnce({ ok: false });
    await open(key);
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'The people could not be read.' });
    expect(menuMock).not.toHaveBeenCalled();
  });
});

describe('milestone', () => {
  test('has "Any milestone", "Issues with no milestone" and the titles, with "Any milestone" ticked when none is named', async () => {
    await open('milestone');
    expect(api.getIssueCandidates).toHaveBeenCalledWith('p1', PATH, { kind: 'milestones', query: null });
    expect(labelsOf()).toEqual(['Any milestone', 'Issues with no milestone', 'v1', 'v 2']);
    expect(ticked()).toEqual(['Any milestone']);
  });

  test('a choice writes the title, quoted when it holds a space, and replaces the one before', async () => {
    queryIs('is:open milestone:v1');
    await open('milestone');
    expect(ticked()).toEqual(['v1']);
    choose('v 2');
    expect(query()).toBe('is:open milestone:"v 2"');
  });

  test('"Issues with no milestone" writes no:milestone, and is ticked when the query has it', async () => {
    queryIs('is:open milestone:v1');
    await open('milestone');
    choose('Issues with no milestone');
    expect(query()).toBe('is:open no:milestone');
    await open('milestone');
    expect(ticked()).toEqual(['Issues with no milestone']);
    expect(labelsOf()).toEqual(['Any milestone', 'Issues with no milestone', 'v1', 'v 2']);
    choose('Any milestone');
    expect(query()).toBe('is:open');
  });

  test('a milestone the query names that is not open any more is still listed, ticked', async () => {
    queryIs('is:open milestone:old');
    await open('milestone');
    expect(labelsOf()).toEqual(['Any milestone', 'Issues with no milestone', 'old', 'v1', 'v 2']);
    expect(ticked()).toEqual(['old']);
  });

  test('a repository with no milestones offers the two ways to leave it open', async () => {
    candidateItems.milestones = undefined;
    await open('milestone');
    expect(labelsOf()).toEqual(['Any milestone', 'Issues with no milestone']);
  });

  test("a read that failed is a line over the view, in main's words or in ours, and no menu", async () => {
    api.getIssueCandidates.mockResolvedValueOnce({ error: 'No network' });
    await open('milestone');
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'No network' });
    api.getIssueCandidates.mockResolvedValueOnce({ ok: false });
    await open('milestone');
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'The milestones could not be read.' });
    expect(menuMock).not.toHaveBeenCalled();
  });
});

describe('labels', () => {
  const popover = (): SidePickerOptions => must(pickerMock.mock.lastCall?.[0]);

  test("opens the labels' popover at the button, with the labels the query names ticked", async () => {
    queryIs('is:open label:bug');
    const anchor = await open('label');
    expect(api.getIssueCandidates).toHaveBeenCalledWith('p1', PATH, { kind: 'labels', query: null });
    expect(popover().side).toBe('labels');
    expect(popover().anchor).toBe(anchor);
    expect([...popover().current.keys()]).toEqual(['L1']);
    expect(menuMock).not.toHaveBeenCalled();
  });

  test('with no label named nothing is ticked', async () => {
    await open('label');
    expect([...popover().current.keys()]).toEqual([]);
  });

  test('a label named that the first page did not hold stays named, by its name', async () => {
    queryIs('is:open label:bug label:"good first issue"');
    await open('label');
    expect([...popover().current.entries()]).toEqual([
      ['L1', labels[0]],
      ['name:good first issue', { id: 'name:good first issue', name: 'good first issue', color: '' }],
    ]);
  });

  test('closing writes the names chosen into the query and reads the list', async () => {
    queryIs('is:open label:bug label:"good first issue" author:ann');
    await open('label');
    await popover().read('');
    popover().onClose(new Set(['L2', 'name:good first issue']));
    expect(query()).toBe('is:open author:ann label:ui label:"good first issue"');
    await flush();
    expect(api.getIssues).toHaveBeenCalledWith('p1', PATH, { query: 'is:open author:ann label:ui label:"good first issue"' });
  });

  test('closing with nothing chosen takes the labels out of the query', async () => {
    queryIs('is:open label:bug');
    await open('label');
    popover().onClose(new Set());
    expect(query()).toBe('is:open');
  });

  test('an answer with no labels leaves every label named by its name', async () => {
    candidateItems.labels = undefined;
    queryIs('is:open label:bug');
    await open('label');
    expect([...popover().current.keys()]).toEqual(['name:bug']);
  });

  test('a click on the button while the popover is open closes it instead', async () => {
    closeMock.mockReturnValue(true);
    await open('label');
    expect(pickerMock).not.toHaveBeenCalled();
  });

  test("a read that failed is a line over the view, in main's words or in ours, and no popover", async () => {
    api.getIssueCandidates.mockResolvedValueOnce({ error: 'No network' });
    await open('label');
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'No network' });
    api.getIssueCandidates.mockResolvedValueOnce({ ok: false });
    await open('label');
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'The labels could not be read.' });
    expect(pickerMock).not.toHaveBeenCalled();
  });
});
