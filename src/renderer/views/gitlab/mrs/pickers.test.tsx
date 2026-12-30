// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the view picks from the project's own: labels and people in the Pull Requests' popover, a milestone and a branch in a menu,
// against a canned window.api and stand-ins for the popover and the menu.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('../../pull-requests/side-picker', () => ({ openPrSidePicker: vi.fn(), closeOpenSidePicker: vi.fn() }));

import { showContextMenu } from '../../../ui/context-menu';
import type { MenuEntry } from '../../../ui/context-menu';
import { closeOpenSidePicker, openPrSidePicker } from '../../pull-requests/side-picker';
import type { SidePickerOptions } from '../../pull-requests/side-picker';
import { PATH, ann, bug, makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import type { MrsController } from './controller';
import { candidates, pickBranch, pickLabels, pickMilestone, pickPeople } from './pickers';
import { unchecked } from '../../../../../testing/stand-in';

const menuMock = vi.mocked(showContextMenu);
const pickerMock = vi.mocked(openPrSidePicker);
const closeMock = vi.mocked(closeOpenSidePicker);

let world: World;
let ctl: MrsController;
beforeEach(() => {
  world = setUpWorld();
  vi.resetAllMocks();
  closeMock.mockReturnValue(false);
  ctl = makeCtl().ctl;
});
afterEach(tearDownWorld);

const opened = (): SidePickerOptions => unchecked<SidePickerOptions>(pickerMock.mock.lastCall?.[0]);
const rows = (): (MenuEntry & { label?: string; icon?: string; hint?: string; head?: string; onClick?: () => void })[] => unchecked<never>(menuMock.mock.lastCall?.[0]);

describe('candidates', () => {
  test('asks main for the kind and the search of the project, naming the remote', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: [] });
    await candidates(ctl, 'labels', 'bu');
    expect(world.api.getGitlabMergeRequestCandidates).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'labels', query: 'bu' });
    await candidates(ctl, 'users', null);
    expect(world.api.getGitlabMergeRequestCandidates).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', kind: 'users' });
  });
});

describe('labels and people in the popover', () => {
  const pick = (kind: 'labels' | 'people', current: never[], done = vi.fn()) => {
    const anchor = document.createElement('button');
    if (kind === 'labels') pickLabels({ ctl, anchor, current, done });
    else pickPeople({ ctl, anchor, current, done });
    return { anchor, done };
  };

  test('a click while the popover is open closes it instead of opening another', () => {
    closeMock.mockReturnValue(true);
    pick('labels', unchecked<never>([bug]));
    expect(pickerMock).not.toHaveBeenCalled();
  });

  test('labels are keyed by their name, and the current ones are ticked', () => {
    const { anchor } = pick('labels', unchecked<never>([bug]));
    expect(opened().side).toBe('labels');
    expect(opened().anchor).toBe(anchor);
    expect([...opened().current.keys()]).toEqual(['bug']);
    expect(opened().current.get('bug')).toMatchObject({ name: 'bug', color: 'd9534f', description: 'Broken' });
  });

  test('people are keyed by their number, with their user name to show', () => {
    pick('people', unchecked<never>([ann]));
    expect(opened().side).toBe('assignees');
    expect(opened().current.get('7')).toEqual({ id: '7', login: 'ann', name: 'Ann Lee', avatar: null });
  });

  test('reading the candidates gives them as the popover takes them, and remembers them', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: [{ id: 8, username: 'bob', name: 'Bob Ray', avatar: 'https://x/b.png' }] });
    const { done } = pick('people', []);
    const result = await opened().read('bo');
    expect(result).toEqual({ ok: true, items: [{ id: '8', login: 'bob', name: 'Bob Ray', avatar: 'https://x/b.png' }] });
    expect(world.api.getGitlabMergeRequestCandidates).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'users', query: 'bo' });
    opened().onClose(new Set(['8']));
    expect(done).toHaveBeenCalledWith([{ id: 8, username: 'bob', name: 'Bob Ray', avatar: 'https://x/b.png' }]);
  });

  test('labels read and chosen come back whole, in the order they are chosen; what was never seen is left out', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: [{ name: 'ui', color: '0000ff', description: '' }] });
    const { done } = pick('labels', unchecked<never>([bug]));
    await opened().read('');
    opened().onClose(new Set(['ui', 'bug', 'ghost']));
    expect(done).toHaveBeenCalledWith([
      { name: 'ui', color: '0000ff', description: '' },
      { name: 'bug', color: 'd9534f', description: 'Broken' },
    ]);
  });

  test('candidates that cannot be read pass the error on; a person with no avatar or a label with no colour is as it is', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: false, error: 'Nope' });
    pick('people', []);
    expect(await opened().read('x')).toEqual({ ok: false, error: 'Nope', items: [] });
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items: [{ id: 9, username: 'cy', name: 'Cy' }] });
    await opened().read('');
    opened().onClose(new Set(['9']));
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true });
    expect((await opened().read(''))?.items).toEqual([]);
  });
});

describe('a milestone in a menu', () => {
  const items = [
    { id: 4, iid: 1, title: '1.0', state: 'active', dueDate: '2027-01-01' },
    { id: 5, iid: 2, title: '2.0', state: 'active', dueDate: null },
  ];

  test('lists "No milestone" and the active ones, the current ticked, and a choice is handed over', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true, items });
    const done = vi.fn();
    await pickMilestone(ctl, document.createElement('button'), { id: 5 }, done);
    expect(rows().map((row) => row.label ?? row.head)).toEqual(['Set milestone', 'No milestone', '1.0', '2.0']);
    expect(rows().map((row) => Boolean(row.icon))).toEqual([false, false, false, true]);
    expect(rows()[2]?.hint).toMatch(/^due /);
    expect(rows()[3]?.hint).toBeUndefined();
    rows()[2]?.onClick?.();
    expect(done).toHaveBeenCalledWith(items[0]);
    rows()[1]?.onClick?.();
    expect(done).toHaveBeenLastCalledWith(null);
  });

  test('with no milestone held, "No milestone" is ticked; a milestone list that is missing is an empty one', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true });
    await pickMilestone(ctl, document.createElement('button'), null, vi.fn());
    expect(rows().map((row) => Boolean(row.icon))).toEqual([false, true]);
  });

  test('milestones that cannot be read are said over the view', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: false });
    await pickMilestone(ctl, document.createElement('button'), null, vi.fn());
    expect(menuMock).not.toHaveBeenCalled();
    expect(ctl.data.notice).toEqual({ kind: 'error', text: 'The milestones could not be read.' });
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ error: 'Nope' });
    await pickMilestone(ctl, document.createElement('button'), null, vi.fn());
    expect(ctl.data.notice?.text).toBe('Nope');
  });
});

describe('a branch in a menu', () => {
  test('lists the branches, the default one marked and the current ticked, and a choice is handed over', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({
      ok: true,
      items: [
        { name: 'main', default: true },
        { name: 'dev', default: false },
      ],
    });
    const done = vi.fn();
    await pickBranch({ ctl, anchor: document.createElement('button'), current: 'dev', done, head: 'Source branch' });
    expect(rows().map((row) => row.label ?? row.head)).toEqual(['Source branch', 'main', 'dev']);
    expect(rows().map((row) => row.hint)).toEqual([undefined, 'default', undefined]);
    expect(rows().map((row) => Boolean(row.icon))).toEqual([false, false, true]);
    rows()[1]?.onClick?.();
    expect(done).toHaveBeenCalledWith('main');
  });

  test('branches that cannot be read are said over the view; none is an empty menu', async () => {
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: false });
    await pickBranch({ ctl, anchor: document.createElement('button'), current: '', done: vi.fn(), head: 'x' });
    expect(ctl.data.notice?.text).toBe('The branches could not be read.');
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ error: 'Nope' });
    await pickBranch({ ctl, anchor: document.createElement('button'), current: '', done: vi.fn(), head: 'x' });
    expect(ctl.data.notice?.text).toBe('Nope');
    world.api.getGitlabMergeRequestCandidates.mockResolvedValue({ ok: true });
    await pickBranch({ ctl, anchor: document.createElement('button'), current: '', done: vi.fn(), head: 'Branch' });
    expect(rows().map((row) => row.head)).toEqual(['Branch']);
  });
});
