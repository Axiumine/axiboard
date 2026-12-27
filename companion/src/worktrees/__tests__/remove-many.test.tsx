// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import RemoveManyWorktreesScreen from '@/app/worktrees/remove-many';
import { setPicked, setRemoving, usePicked, useWorktreePicks, useWorktreeRemovals } from '../selection';

const mockRouter = { back: jest.fn() };
let mockFocused = true;
const mockAsk = jest.fn(async (..._args: unknown[]) => ({ ok: true }));
const mockNotice = jest.fn();
const mockReload = jest.fn();
let mockData: unknown;
let mockRunning = new Map<string, unknown[]>();

jest.mock('expo-router', () => ({ router: { back: () => mockRouter.back() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ projectId: 'p' }), useNavigation: () => ({ isFocused: () => mockFocused }) }));
jest.mock('@/store/connection', () => ({ useConnection: (pick: (s: unknown) => unknown) => pick({ status: { state: 'online' } }) }));
jest.mock('@/worktrees/queries', () => ({
  ask: (...args: unknown[]) => mockAsk(...args),
  reloadWorktrees: (id: string) => mockReload(id),
  setNotice: (...args: unknown[]) => mockNotice(...args),
  useProjectWorktrees: () => ({ data: mockData }),
  useRunningByWorktree: () => mockRunning,
  HOOK_TIMEOUT_MS: 2,
  SLOW_TIMEOUT_MS: 1,
}));
jest.mock('@/components/form', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const host = (type: string) => (props: Record<string, unknown>) => createElement(type, props, props.children as never);
  return { Code: host('code'), Hint: host('hint'), SwitchRow: host('switch'), PrimaryButton: host('primary'), formStyles: {} };
});

const wt = (name: string, extra: object = {}) => ({ path: `/work/app.worktrees/${name}`, branch: name, exists: true, ...extra });
const worktrees = [wt('dirty', { dirty: true }), wt('held', { locked: true }), wt('loose', { branch: '', detached: true, head: 'abcdef123456' })];
const listing = (preRemoveCmd?: string) => ({ repositories: [{ id: 'r', name: 'app', mainPath: '/work/app', worktrees }], settings: { preRemoveCmd }, homeDir: '/work' });

async function screen() {
  const renderer = createRoot();
  await act(async () => {
    renderer.render(<RemoveManyWorktreesScreen />);
  });
  const all = (type: string) => renderer.container.queryAll((node) => node.type === type);
  return { all, text: () => JSON.stringify(renderer.container.toJSON()) };
}

beforeEach(() => {
  mockData = listing();
  mockRunning = new Map();
  setPicked(
    'p',
    worktrees.map((w) => w.path),
  );
  mockAsk.mockClear();
  mockRouter.back.mockClear();
  mockFocused = true;
  setRemoving('p', null);
});

describe('removing the ticked worktrees from the phone', () => {
  it('lists every one, with its switches, and removes those turned on', async () => {
    mockData = listing('make clean');
    mockRunning = new Map([[worktrees[0].path, [{}]]]);
    const view = await screen();
    for (const name of ['dirty', 'held', 'abcdef12', 'make clean', '1 running']) expect(view.text()).toContain(name);
    const switches = () => view.all('switch');
    expect(switches()).toHaveLength(3);
    for (const index of [0, 1, 2])
      await act(async () => {
        (switches()[index].props.onChange as (on: boolean) => void)(true);
      });
    await act(async () => {
      await (view.all('primary')[0].props.onPress as () => Promise<void>)();
    });
    expect(mockAsk).toHaveBeenCalledTimes(3);
    expect(mockAsk).toHaveBeenCalledWith('worktree-remove', ['p', worktrees[0].path, { unlock: false, force: true, deleteBranch: true }], 2);
    expect(mockNotice).toHaveBeenCalledWith('p', expect.objectContaining({ kind: 'ok', text: 'Removed 3 of 3 worktrees' }));
    expect(useWorktreePicks.getState().byProject.p).toBeNull();
    expect(mockRouter.back).toHaveBeenCalled();
    expect(mockReload).toHaveBeenCalledWith('p');
  });

  it('has nothing to do with nothing picked, or before the list is read', async () => {
    mockData = undefined;
    setPicked('p', null);
    const view = await screen();
    expect(view.all('primary')[0].props.disabled).toBe(true);
    expect(view.all('switch')).toHaveLength(0);
  });

  it('counts two sessions and gives a removal the usual time', async () => {
    mockRunning = new Map([[worktrees[2].path, [{}, {}]]]);
    const view = await screen();
    expect(view.text()).toContain('their');
    await act(async () => {
      await (view.all('primary')[0].props.onPress as () => Promise<void>)();
    });
    expect(mockAsk).toHaveBeenCalledWith('worktree-remove', ['p', worktrees[2].path, { unlock: false, force: false, deleteBranch: false }], 1);
  });

  it('left while it removes, goes back from no other screen', async () => {
    mockFocused = false;
    const view = await screen();
    await act(async () => {
      await (view.all('primary')[0].props.onPress as () => Promise<void>)();
    });
    expect(mockNotice).toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('opened again while it removes, shows it and starts no second removal', async () => {
    setRemoving('p', 'Removing loose…');
    const view = await screen();
    expect(view.all('primary')[0].props).toMatchObject({ busy: true, busyLabel: 'Removing loose…' });
    await act(async () => {
      await (view.all('primary')[0].props.onPress as () => Promise<void>)();
    });
    expect(mockAsk).not.toHaveBeenCalled();
  });

  it('can be started again after one that failed', async () => {
    mockAsk.mockRejectedValueOnce(new Error('gone'));
    const view = await screen();
    await act(async () => {
      await expect((view.all('primary')[0].props.onPress as () => Promise<void>)()).rejects.toThrow('gone');
    });
    expect(useWorktreeRemovals.getState().byProject.p).toBeNull();
  });

  it('reads the picks of a project', async () => {
    let seen: readonly string[] | null = [];
    const Probe = () => {
      seen = usePicked('other');
      return null;
    };
    await act(async () => {
      createRoot().render(<Probe />);
    });
    expect(seen).toBeNull();
  });
});
