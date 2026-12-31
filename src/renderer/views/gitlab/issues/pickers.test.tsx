// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the view picks from the project's own: labels and people in the Pull Requests' popover, a milestone in a menu,
// against a canned window.api and stand-ins for the popover and the menu.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('../../pull-requests/side-picker', () => ({ openPrSidePicker: vi.fn(), closeOpenSidePicker: vi.fn() }));

import { PATH, makeCtl, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-issues-kit';
import type { World } from '../../../../../testing/gitlab-issues-kit';
import { showContextMenu } from '../../../ui/context-menu';
import type { MenuEntry } from '../../../ui/context-menu';
import { PICONS } from '../../../ui/icons';
import { closeOpenSidePicker, openPrSidePicker } from '../../pull-requests/side-picker';
import type { PickItem, SidePickerOptions } from '../../pull-requests/side-picker';
import type { IssuesController } from './controller';
import { candidates, pickItems, pickMilestone, withScopes } from './pickers';
import { callsOf } from '../../../../../testing/must';
import { unchecked } from '../../../../../testing/stand-in';

const menuMock = vi.mocked(showContextMenu);
const pickerMock = vi.mocked(openPrSidePicker);
const closeMock = vi.mocked(closeOpenSidePicker);

const bug: PickItem = { id: 'bug', name: 'bug', color: 'f00' };
const typed: PickItem = { id: 'type::feature', name: 'type::feature', color: '0f0' };
const typedToo: PickItem = { id: 'type::bug', name: 'type::bug', color: '0f0' };
const ann: PickItem = { id: '10', login: 'ann' };

let world: World;
let ctl: IssuesController;
beforeEach(() => {
  vi.resetAllMocks();
  world = setUpWorld();
  closeMock.mockReturnValue(false);
  ctl = makeCtl();
});
afterEach(tearDownWorld);

const opened = (): SidePickerOptions => unchecked<SidePickerOptions>(pickerMock.mock.lastCall?.[0]);
const rows = (): (MenuEntry & { label?: string; icon?: string; hint?: string; onClick?: () => void })[] => unchecked<never>(menuMock.mock.lastCall?.[0]);

test('candidates ask main for the kind and the query of the repository, on the remote in use', async () => {
  world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true, items: [bug] });
  expect(await candidates(ctl, 'labels', 'bu')).toEqual({ ok: true, items: [bug] });
  expect(world.api.getGitlabIssueCandidates).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'labels', query: 'bu' });
  world.api.getGitlabIssueCandidates.mockResolvedValue(null);
  expect(await candidates(ctl, 'milestones', null)).toEqual({ error: 'No answer from Axiboard.' });
});

test('the scoped labels are offered with one wildcard for each scope, before the labels', () => {
  expect(withScopes([bug, typed, typedToo, { id: 'x', color: '' }]).map((item) => item.id)).toEqual(['type::*', 'bug', 'type::feature', 'type::bug', 'x']);
  expect(withScopes([bug])).toEqual([bug]);
});

describe('pickItems', () => {
  test('opens the popover with what is ticked, and hands over what is chosen, whole, when it closes', async () => {
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true, items: [bug, ann] });
    const done = vi.fn();
    const anchor = document.createElement('button');
    pickItems({ ctl, side: 'assignees', anchor, current: [ann], done });
    const options = opened();
    expect(options).toMatchObject({ side: 'assignees', anchor });
    expect([...options.current.keys()]).toEqual(['10']);
    expect(await options.read('b')).toEqual({ ok: true, items: [bug, ann] });
    expect(world.api.getGitlabIssueCandidates).toHaveBeenCalledWith('p1', PATH, { remote: 'origin', kind: 'users', query: 'b' });
    options.onClose(new Set(['10', 'bug', 'gone']));
    expect(done).toHaveBeenCalledWith([ann, bug]);
  });

  test('a filter of labels also offers the scopes, and an error is passed on', async () => {
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true, items: [typed] });
    pickItems({ ctl, side: 'labels', anchor: document.createElement('i'), current: [], done: vi.fn(), scopes: true });
    expect((await opened().read(''))?.items?.map((item) => item.id)).toEqual(['type::*', 'type::feature']);
    expect(world.api.getGitlabIssueCandidates).toHaveBeenLastCalledWith('p1', PATH, { remote: 'origin', kind: 'labels', query: null });
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true });
    expect((await opened().read(''))?.items).toEqual([]);
    world.api.getGitlabIssueCandidates.mockResolvedValue({ error: 'No' });
    expect(await opened().read('')).toEqual({ error: 'No', items: [] });
    pickItems({ ctl, side: 'assignees', anchor: document.createElement('i'), current: [], done: vi.fn(), scopes: true });
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true, items: [typed] });
    expect((await opened().read(''))?.items).toEqual([typed]);
  });

  test('a click on the button while the popover is open closes it and opens no other', () => {
    closeMock.mockReturnValue(true);
    pickItems({ ctl, side: 'labels', anchor: document.createElement('i'), current: [], done: vi.fn() });
    expect(pickerMock).not.toHaveBeenCalled();
  });
});

describe('pickMilestone', () => {
  const v1 = { id: '5', number: 1, title: 'v1', dueOn: '2027-01-15', state: 'active' };
  const v2 = { id: '6', number: 2, title: 'v2', dueOn: null, state: 'active' };

  test('offers no milestone and the active ones, the current one ticked, with the due dates', async () => {
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true, items: [v1, v2] });
    const done = vi.fn();
    await pickMilestone(ctl, document.createElement('i'), { id: '5' }, done);
    const check = PICONS.check(13);
    expect(rows().map((row) => [row.label, row.icon, row.hint])).toEqual([
      [undefined, undefined, undefined],
      ['No milestone', '', undefined],
      ['v1', check, `due ${new Date('2027-01-15').toLocaleDateString()}`],
      ['v2', '', undefined],
    ]);
    rows()[3]?.onClick?.();
    rows()[1]?.onClick?.();
    expect(callsOf(done)).toEqual([[v2], [null]]);
    await pickMilestone(ctl, document.createElement('i'), null, done);
    expect(rows()[1]?.icon).toBe(check);
  });

  test('a milestone list that is not there says so over the view', async () => {
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: false });
    await pickMilestone(ctl, document.createElement('i'), null, vi.fn());
    expect(ctl.data.notice).toEqual({ kind: 'error', text: 'The milestones could not be read.' });
    world.api.getGitlabIssueCandidates.mockResolvedValue({ error: 'No' });
    await pickMilestone(ctl, document.createElement('i'), null, vi.fn());
    expect(ctl.data.notice?.text).toBe('No');
    world.api.getGitlabIssueCandidates.mockResolvedValue({ ok: true });
    await pickMilestone(ctl, document.createElement('i'), null, vi.fn());
    expect(rows()).toHaveLength(2);
  });
});
