// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the view picks from the repository's own: labels and people in the Pull Requests' popover, a milestone in a
// menu, against a canned window.api and stand-ins for the popover and the menu.
// Run: npx vitest run src/renderer/views/issues/pickers.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('../pull-requests/side-picker', () => ({ openPrSidePicker: vi.fn(), closeOpenSidePicker: vi.fn() }));

import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { closeOpenSidePicker, openPrSidePicker } from '../pull-requests/side-picker';
import type { PickItem, SidePickerOptions } from '../pull-requests/side-picker';
import { IssuesController } from './controller';
import { resetIssuesTabState } from './model';
import { pageDeps } from './page-deps';
import { candidates, pickItems, pickMilestone } from './pickers';

const untouched = { ...pageDeps };
const PATH = '/code/widgets';
const api = { getIssueCandidates: vi.fn() };
const menuMock = vi.mocked(showContextMenu);
const pickerMock = vi.mocked(openPrSidePicker);
const closeMock = vi.mocked(closeOpenSidePicker);

const bug: PickItem = { id: 'L1', name: 'bug', color: 'f00' };
const ui: PickItem = { id: 'L2', name: 'ui', color: '00f' };
const ann: PickItem = { id: 'U1', login: 'ann' };
const bob: PickItem = { id: 'U2', login: 'bob' };

let ctl: IssuesController;
let where: { ctl: IssuesController; path: string };

beforeEach(() => {
  resetIssuesTabState();
  vi.resetAllMocks();
  (window as unknown as { api: unknown }).api = api;
  Object.assign(pageDeps, { savedRemote: () => null });
  api.getIssueCandidates.mockResolvedValue({ ok: true, items: [] });
  closeMock.mockReturnValue(false);
  ctl = new IssuesController({ id: 'p1' });
  where = { ctl, path: PATH };
});

afterEach(() => { Object.assign(pageDeps, untouched); });

/** The options the popover was opened with. */
const opened = (): SidePickerOptions => pickerMock.mock.lastCall?.[0] as SidePickerOptions;

/** The rows of the menu that was shown. */
const rows = (): (MenuEntry & { label?: string; icon?: string; hint?: string; head?: string; onClick?: () => void })[] => menuMock.mock.lastCall?.[0] as never;

describe('candidates', () => {
  test('asks main for the kind and the query of the repository, naming the remote when one was chosen', async () => {
    api.getIssueCandidates.mockResolvedValue({ ok: true, items: [bug] });
    expect(await candidates(where, 'labels', 'bu')).toEqual({ ok: true, items: [bug] });
    expect(api.getIssueCandidates).toHaveBeenCalledWith('p1', PATH, { kind: 'labels', query: 'bu' });
    ctl.repoData(PATH).remote = 'upstream';
    await candidates(where, 'users', null);
    expect(api.getIssueCandidates).toHaveBeenLastCalledWith('p1', PATH, { remote: 'upstream', kind: 'users', query: null });
  });

  test('answers an error in words when main does not answer', async () => {
    api.getIssueCandidates.mockResolvedValue(null);
    expect(await candidates(where, 'milestones', null)).toEqual({ error: 'No answer from Axiboard.' });
  });
});

describe('pickItems', () => {
  const pick = (side: 'labels' | 'assignees', current: PickItem[], done = vi.fn()): { anchor: HTMLElement; done: typeof done } => {
    const anchor = document.createElement('button');
    pickItems({ where, side, anchor, current, done });
    return { anchor, done };
  };

  test('a click while the popover is open closes it instead of opening another', () => {
    closeMock.mockReturnValue(true);
    pick('labels', [bug]);
    expect(pickerMock).not.toHaveBeenCalled();
  });

  test('opens the popover from the button, with what is held ticked, by id', () => {
    const { anchor } = pick('assignees', [ann, bob]);
    expect(pickerMock).toHaveBeenCalledTimes(1);
    expect(opened().side).toBe('assignees');
    expect(opened().anchor).toBe(anchor);
    expect([...opened().current.keys()]).toEqual(['U1', 'U2']);
    expect(opened().current.get('U1')).toBe(ann);
  });

  test('reads the labels for the filter typed, or all of them for no filter', async () => {
    api.getIssueCandidates.mockResolvedValue({ ok: true, items: [bug] });
    pick('labels', []);
    expect(await opened().read('bu')).toEqual({ ok: true, items: [bug] });
    expect(api.getIssueCandidates).toHaveBeenLastCalledWith('p1', PATH, { kind: 'labels', query: 'bu' });
    await opened().read('');
    expect(api.getIssueCandidates).toHaveBeenLastCalledWith('p1', PATH, { kind: 'labels', query: null });
  });

  test('reads people for the assignees', async () => {
    pick('assignees', []);
    await opened().read('an');
    expect(api.getIssueCandidates).toHaveBeenCalledWith('p1', PATH, { kind: 'users', query: 'an' });
  });

  test('closing hands over what is chosen: the ones held and the ones read, in the order chosen', async () => {
    api.getIssueCandidates.mockResolvedValue({ ok: true, items: [ui, bug] });
    const { done } = pick('labels', [bug]);
    await opened().read('');
    opened().onClose(new Set(['L2', 'L1']));
    expect(done).toHaveBeenCalledWith([ui, bug]);
  });

  test('an id that was never seen is dropped, and nothing chosen is an empty choice', () => {
    const { done } = pick('labels', [bug]);
    opened().onClose(new Set(['L1', 'gone']));
    expect(done).toHaveBeenLastCalledWith([bug]);
    opened().onClose(new Set());
    expect(done).toHaveBeenLastCalledWith([]);
  });

  test('a read that fails or brings no items hands the popover the answer and sees nothing new', async () => {
    const { done } = pick('labels', [bug]);
    api.getIssueCandidates.mockResolvedValueOnce({ error: 'No network' });
    expect(await opened().read('x')).toEqual({ error: 'No network' });
    api.getIssueCandidates.mockResolvedValueOnce({ ok: true });
    expect(await opened().read('y')).toEqual({ ok: true });
    opened().onClose(new Set(['L1']));
    expect(done).toHaveBeenCalledWith([bug]);
  });
});

describe('pickMilestone', () => {
  const march = '2026-03-15T00:00:00Z';
  const v1 = { id: 'M1', number: 1, title: 'v1', dueOn: march };
  const v2 = { id: 'M2', number: 2, title: 'v2', dueOn: null };
  const v3 = { id: 'M3', number: 3, title: 'v3' };

  test('an error is a line over the view, in main\'s words or in ours, and no menu', async () => {
    api.getIssueCandidates.mockResolvedValueOnce({ error: 'No network' });
    await pickMilestone(where, document.body, null, vi.fn());
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'No network' });
    api.getIssueCandidates.mockResolvedValueOnce({ ok: false });
    await pickMilestone(where, document.body, null, vi.fn());
    expect(ctl.repoData(PATH).notice).toEqual({ kind: 'error', text: 'The milestones could not be read.' });
    expect(menuMock).not.toHaveBeenCalled();
  });

  test('asks for the milestones of the repository, with no filter', async () => {
    await pickMilestone(where, document.body, null, vi.fn());
    expect(api.getIssueCandidates).toHaveBeenCalledWith('p1', PATH, { kind: 'milestones', query: null });
  });

  test('the menu has a heading, "No milestone" and one row per milestone, at the button', async () => {
    api.getIssueCandidates.mockResolvedValue({ ok: true, items: [v1, v2, v3] });
    const anchor = document.createElement('button');
    await pickMilestone(where, anchor, null, vi.fn());
    expect(menuMock.mock.lastCall?.[1]).toEqual({ anchor });
    expect(rows().map(row => row.head ?? row.label)).toEqual(['Set milestone', 'No milestone', 'v1', 'v2', 'v3']);
    expect(rows()[3]?.hint).toBeUndefined();
    expect(rows()[4]?.hint).toBeUndefined();
    expect(rows()[2]?.hint).toBe(`due ${new Date(march).toLocaleDateString()}`);
  });

  test('with no milestone held "No milestone" is ticked', async () => {
    api.getIssueCandidates.mockResolvedValue({ ok: true, items: [v1, v2] });
    await pickMilestone(where, document.body, null, vi.fn());
    expect(rows().map(row => row.icon)).toEqual([undefined, PICONS.check(13), '', '']);
  });

  test('with one held, it is ticked instead', async () => {
    api.getIssueCandidates.mockResolvedValue({ ok: true, items: [v1, v2] });
    await pickMilestone(where, document.body, { id: 'M2' }, vi.fn());
    expect(rows().map(row => row.icon)).toEqual([undefined, '', '', PICONS.check(13)]);
  });

  test('a choice is handed to the caller: the milestone, or none', async () => {
    api.getIssueCandidates.mockResolvedValue({ ok: true, items: [v1] });
    const done = vi.fn();
    await pickMilestone(where, document.body, null, done);
    rows()[2]?.onClick?.();
    expect(done).toHaveBeenLastCalledWith(v1);
    rows()[1]?.onClick?.();
    expect(done).toHaveBeenLastCalledWith(null);
  });

  test('a repository with no milestones offers only "No milestone"', async () => {
    api.getIssueCandidates.mockResolvedValue({ ok: true });
    await pickMilestone(where, document.body, null, vi.fn());
    expect(rows().map(row => row.head ?? row.label)).toEqual(['Set milestone', 'No milestone']);
  });
});
