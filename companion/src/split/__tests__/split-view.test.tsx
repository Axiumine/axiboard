// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, request, settle, show, unmountAll } from '@/agents/testing/desktop';
import { pressLabel, textsOf } from '@/activity/testing/press';
import { SplitView } from '../SplitView';
import { layoutOf, splitPane, zoom } from '../store';
import { tileIds } from '@axiboard/shared/tile-layout';

const mockPrefs: Record<string, unknown> = {};
jest.mock('@/store/prefs', () => ({ loadPrefs: () => mockPrefs, savePrefs: (patch: object) => Object.assign(mockPrefs, patch) }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/shell/words', () => ({ ON_COMPUTER: true, DEVICE: 'computer', SCREEN: 'window', APP_NAME: 'Axiboard' }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/project/SwipeTabs', () => ({ useSwipeHold: jest.fn() }));
jest.mock('@/sessions/refresh', () => ({ refreshSessionLists: jest.fn() }));
jest.mock('@/components/TerminalView', () => ({
  TerminalView: (props: { sessionId: string }) => jest.requireActual<typeof import('react')>('react').createElement('terminal', { ...props, accessibilityLabel: `terminal ${props.sessionId}` }),
}));
jest.mock('@/components/SessionRow', () => ({ STATE_COLORS: {} }));
jest.mock('@/components/session/NotRunningCard', () => ({
  NotRunningCard: () => jest.requireActual<typeof import('react')>('react').createElement('stopped', { accessibilityLabel: 'stopped' }),
}));
jest.mock('@/components/session/PermissionAnswer', () => ({
  PermissionAnswer: ({ sessionId }: { sessionId: string }) => jest.requireActual<typeof import('react')>('react').createElement('permission', { accessibilityLabel: `permission ${sessionId}` }),
}));
jest.mock('@/components/session/OfflineNote', () => ({
  OfflineNote: () => jest.requireActual<typeof import('react')>('react').createElement('note', { accessibilityLabel: 'offline note' }),
}));
jest.mock('@/components/SessionActions', () => ({
  SessionActions: ({ session, extra }: { session: object | null; extra: { label: string; onPress: () => void }[] }) => (session ? extra.map((option) => jest.requireActual<typeof import('react')>('react').createElement('option', { key: option.label, accessibilityLabel: option.label, onPress: option.onPress })) : null),
}));
jest.mock('@/components/Sheet', () => ({
  Sheet: ({ options = [] }: { options?: { label: string; onPress: () => void }[] }) => options.map((option) => jest.requireActual<typeof import('react')>('react').createElement('option', { key: option.label, accessibilityLabel: option.label, onPress: option.onPress })),
}));

const scope = 'computer:d';
const onShow = jest.fn();
const session = (sessionId: string, name: string) => ({ sessionId, name, summary: name, projectPath: '/demo/shop', projectId: 'p', runtime: 'claude' });
const view = (focused = 'a', visible = true) => createElement(SplitView, { scope, layout: layoutOf(scope, 'a')!, focused, onShow, visible });

async function drawn(focused = 'a') {
  const screen = await show(view(focused));
  const area = screen.container.queryAll((node) => !!node.props.onLayout)[0]!;
  await act(async () => area.props.onLayout({ nativeEvent: { layout: { width: 1000, height: 600 } } }));
  return screen;
}
const all = (screen: Awaited<ReturnType<typeof drawn>>, label: string) => screen.container.queryAll((node) => node.props.accessibilityLabel === label);

beforeEach(() => {
  newDesktop();
  onShow.mockClear();
  delete mockPrefs.splitLayouts;
  zoom(null);
  desktop.state.live = { a: {}, b: {}, c: {} };
  desktop.answers['get-projects'] = () => [{ projectPath: '/demo/shop', sessions: [session('a', 'Cart total'), session('b', 'Wishlist'), session('c', 'Postal codes')] }];
  desktop.answers['get-harnesses'] = () => [
    { id: 'claude', label: 'Claude Code', enabled: true },
    { id: 'codex', label: 'Codex', enabled: true },
  ];
  desktop.answers['get-effective-settings'] = () => ({});
  desktop.answers['launch-session'] = () => ({ sessionId: 'new' });
  splitPane(scope, 'a', 'b', 'right');
});
afterEach(unmountAll);

describe('the split of a session', () => {
  it('shows a live terminal in each pane, and moves the keyboard by click and by arrow', async () => {
    const screen = await drawn();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Cart total', 'Wishlist']));
    expect(all(screen, 'terminal a')[0]!.props.focused).toBe(true);
    expect(all(screen, 'terminal b')[0]!.props.focused).toBe(false);
    await act(async () => all(screen, 'terminal b')[0]!.props.onFocused());
    expect(onShow).toHaveBeenLastCalledWith('b');
    onShow.mockClear();
    await act(async () => all(screen, 'terminal a')[0]!.props.onPaneKey('ArrowRight'));
    expect(onShow).toHaveBeenLastCalledWith('b');
  });

  it('maximizes one pane and leaves no other terminal live', async () => {
    const screen = await drawn();
    expect(await pressLabel(screen, 'Maximize')).toBe(true);
    expect(all(screen, 'terminal b')).toHaveLength(0);
    expect(all(screen, 'terminal a').length).toBeGreaterThan(0);
    expect(await pressLabel(screen, 'Restore the panes')).toBe(true);
    expect(all(screen, 'terminal b').length).toBeGreaterThan(0);
  });

  it('takes a pane out and shows the one beside it', async () => {
    splitPane(scope, 'b', 'c', 'down');
    const screen = await drawn();
    expect(await pressLabel(screen, 'Remove from split')).toBe(true);
    expect(onShow).toHaveBeenLastCalledWith('b');
    expect(tileIds(layoutOf(scope, 'b')!.tree)).toEqual(['b', 'c']);
  });

  it('starts a session like the one split from a pane menu', async () => {
    const screen = await drawn();
    expect(await pressLabel(screen, 'Actions for Cart total')).toBe(true);
    await act(async () => all(screen, 'Split down')[0]!.props.onPress());
    await settle();
    await act(async () => all(screen, 'Like this session')[0]!.props.onPress());
    await settle();
    expect(asked('launch-session')[0]).toEqual([{ mode: 'new', projectPath: '/demo/shop', projectId: 'p', trackId: undefined, runtime: 'claude', options: {} }]);
    expect(onShow).toHaveBeenLastCalledWith('new');
    expect(tileIds(layoutOf(scope, 'a')!.tree)).toEqual(['a', 'new', 'b']);
  });

  it('adds an open session, and drops a pane whose session is gone', async () => {
    const screen = await drawn();
    await pressLabel(screen, 'Actions for Cart total');
    await act(async () => all(screen, 'Add to split…')[0]!.props.onPress());
    await settle();
    await act(async () => all(screen, 'Postal codes')[0]!.props.onPress());
    expect(tileIds(layoutOf(scope, 'a')!.tree)).toContain('c');
    desktop.answers['get-projects'] = () => [{ projectPath: '/demo/shop', sessions: [session('a', 'Cart total'), session('b', 'Wishlist')] }];
    desktop.state.live = { a: {}, b: {} };
    const { queryClient } = jest.requireActual<typeof import('@/remote/query')>('@/remote/query');
    await act(async () => queryClient.refetchQueries());
    await screen.again(view());
    expect(tileIds(layoutOf(scope, 'a')!.tree)).toEqual(['a', 'b']);
  });

  it('keeps a stopped agent in its pane, and has no terminal out of sight', async () => {
    desktop.state.live = { a: {} };
    const screen = await drawn();
    expect(all(screen, 'stopped').length).toBeGreaterThan(0);
    expect(all(screen, 'terminal b')).toHaveLength(0);
    expect(request).toHaveBeenCalled();
  });

  it('asks for a permission in the pane of each running agent, and says in each why nothing is written', async () => {
    const screen = await drawn();
    expect(all(screen, 'permission a').length).toBeGreaterThan(0);
    expect(all(screen, 'permission b').length).toBeGreaterThan(0);
    expect(all(screen, 'offline note')).toHaveLength(2);
  });

  it('offers to resume nothing on a computer that is not reached', async () => {
    desktop.state.live = { a: {} };
    desktop.state.offlineSince = 1;
    const screen = await drawn();
    expect(all(screen, 'stopped')).toHaveLength(0);
    expect(all(screen, 'permission b')).toHaveLength(0);
  });
});
