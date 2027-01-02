// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createElement, type ComponentProps, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import { TerminalKeys } from '@/components/composer/TerminalKeys';
import { SessionTab } from '@/components/project/tabs/SessionTab';

// The project's Session tab: the menu of a session that is over, the lines that give way to the keys, and what is on
// show after a turn of the phone.

let mockComputer = false;
let mockWidth = 412;
let mockHeight = 915;
let mockData: Record<string, unknown> = {};

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-clipboard', () => ({}));
jest.mock('expo-router', () => ({ router: {}, useIsFocused: () => true }));
jest.mock('expo-router/react-navigation', () => ({ useNavigationState: () => false, useRoute: () => ({ key: 'r' }) }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
// Defined on the copy: a getter written after a spread is read once, when the two are put together.
jest.mock('@/shell/words', () => Object.defineProperty({ ...jest.requireActual<object>('@/shell/words') }, 'ON_COMPUTER', { get: () => mockComputer }));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<object>('@/layout/size'), useWindowWidth: () => mockWidth, useWindowHeight: () => mockHeight }));
let mockPopOut: (() => void) | null = null;
jest.mock('@/windows/SessionPopOut', () => ({ SESSION_WINDOW: 'Open in new window', useSessionPopOut: () => mockPopOut }));
jest.mock('@/layout/hinge', () => ({ useHinge: () => null, isDuoModel: () => false }));
jest.mock('@/components/session/useSessionData', () => ({ ...jest.requireActual<object>('@/components/session/useSessionData'), useSessionData: () => mockData }));
jest.mock('@/sessions/session-view', () => ({ useOpeningView: (_id: string, asked?: string) => ({ opening: asked ?? 'chat', remember: () => {} }) }));
jest.mock('@/sessions/viewing', () => ({ useViewing: () => () => {} }));
jest.mock('@/agents/composer', () => ({ useChatAsked: () => {} }));
jest.mock('@/split/useBeside', () => ({ useBeside: () => ({ options: [], sheet: null }) }));
jest.mock('@/split/useSplit', () => ({ useSplit: () => ({ layout: null }) }));
jest.mock('@/split/useSplitMenu', () => ({ useSplitMenu: () => ({ options: [], sheet: null, add: null }) }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/SessionRow', () => ({ STATE_COLORS: { idle: '#000' } }));
jest.mock('@/components/AsideForKeyboard', () => ({ AsideForKeyboard: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/components/agents/quality/QualityBar', () => ({ QualityButtons: () => null }));
jest.mock('@/components/ContextMeter', () => ({ ContextMeter: () => null, useContextUsage: () => null }));
jest.mock('@/components/session/SessionSwipe', () => ({ SessionSwipe: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/components/sessions/SessionsSwitchBar', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return { SessionsSwitchBar: ({ children, trailing }: { children?: ReactNode; trailing?: ReactNode }) => react.createElement(react.Fragment, null, children, trailing) };
});
jest.mock('@/components/project/tabs/SessionBand', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return { BandTitle: () => null, BandActions: ({ onMore }: { onMore?: () => void }) => (onMore ? react.createElement('button', { accessibilityLabel: 'Band menu', onPress: onMore }) : null) };
});
jest.mock('@/components/SessionActions', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return { SessionActions: ({ session }: { session: object | null }) => (session ? react.createElement('menu', { accessibilityLabel: 'Session menu' }) : null) };
});
jest.mock('@/components/session/SessionBody', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return { SessionBody: ({ view, onView }: { view: string; onView: (view: string) => void }) => react.createElement('body', { accessibilityLabel: `body ${view}`, onPress: () => onView('terminal') }) };
});
jest.mock('@/components/agents/RunsAs', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return { RunsAs: () => react.createElement('line', { accessibilityLabel: 'Agent line' }) };
});
jest.mock('@/components/session/LaunchedBy', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return { LaunchedBy: () => react.createElement('line', { accessibilityLabel: 'Launched line' }) };
});

const close = jest.fn();
const projectActions = jest.fn();

const dataOf = (over: Record<string, unknown> = {}) => ({ sessionId: 's1', session: { sessionId: 's1', projectPath: '/demo/shop' }, gone: false, unsaved: false, isTerminal: false, state: 'idle', running: false, ...over });

const tab = (over: Partial<ComponentProps<typeof SessionTab>> = {}) =>
  createElement(SessionTab, { projectId: 'p1', sessionId: 's1', view: undefined, active: true, actionsOpen: false, onCloseActions: close, onProjectActions: projectActions, onSessionChange: () => {}, onShowCards: () => {}, onChooseView: () => {}, ...over });

type Screen = Awaited<ReturnType<typeof show>>;
const has = (screen: Screen, label: string) => screen.container.queryAll((node) => node.props.accessibilityLabel === label).length > 0;

beforeEach(() => {
  mockComputer = false;
  mockWidth = 412;
  mockHeight = 915;
  mockData = dataOf();
  close.mockClear();
  projectActions.mockClear();
});
afterEach(unmountAll);

const ended = { gone: true, isTerminal: true };

describe('the menu of the session', () => {
  it('opens from a computer’s band, of a session that is not over', async () => {
    mockComputer = true;
    const screen = await show(tab());
    expect(await pressLabel(screen, 'Band menu')).toBe(true);
    expect(has(screen, 'Session menu')).toBe(true);
  });

  it.each([
    ['a terminal that ended', ended],
    ['a session the computer knows nothing of', { session: undefined, unsaved: true }],
  ])('is not in a computer’s band for %s', async (_name, over) => {
    mockComputer = true;
    mockData = dataOf(over);
    expect(has(await show(tab()), 'Band menu')).toBe(false);
  });

  it('gives its place to the project’s when the header of a phone asks for it', async () => {
    mockData = dataOf(ended);
    const screen = await show(tab({ actionsOpen: true }));
    expect(has(screen, 'Session menu')).toBe(false);
    expect([close.mock.calls.length > 0, projectActions.mock.calls.length > 0]).toEqual([true, true]);
  });

  it('only closes when the session ends under it: the project’s does not open unasked', async () => {
    mockData = dataOf({ isTerminal: true });
    const screen = await show(tab({ actionsOpen: true }));
    mockData = dataOf(ended);
    await screen.again(tab({ actionsOpen: true }));
    expect(has(screen, 'Session menu')).toBe(false);
    expect([close.mock.calls.length, projectActions.mock.calls.length]).toEqual([1, 0]);
  });

  it('is the session’s own from the header of a phone otherwise', async () => {
    const screen = await show(tab({ actionsOpen: true }));
    expect(has(screen, 'Session menu')).toBe(true);
    expect(projectActions).not.toHaveBeenCalled();
  });
});

describe('the lines that only inform', () => {
  const page = (keysOf: string | null) => (
    <>
      {tab()}
      {keysOf ? <TerminalKeys sessionId={keysOf} send={() => {}} held={{}} onHeldChange={() => {}} /> : null}
    </>
  );
  const lines = (screen: Screen) => [has(screen, 'Agent line'), has(screen, 'Launched line')];

  it('give way to the keys of their session in a low window, and come back', async () => {
    mockHeight = 385;
    const screen = await show(page(null));
    expect(lines(screen)).toEqual([true, true]);
    await screen.again(page('s1'));
    expect(lines(screen)).toEqual([false, false]);
    await screen.again(page('s2'));
    expect(lines(screen)).toEqual([true, true]);
    await screen.again(page(null));
    expect(lines(screen)).toEqual([true, true]);
  });

  it('stay with the keys on a phone held upright', async () => {
    const screen = await show(page('s1'));
    expect(lines(screen)).toEqual([true, true]);
  });
});

describe('a turn of the phone', () => {
  it('keeps the view on show, over the one that was asked when the page opened', async () => {
    const screen = await show(tab({ view: 'chat' }));
    expect(await pressLabel(screen, 'body chat')).toBe(true);
    await screen.again(<></>);
    mockWidth = 915;
    await screen.again(tab({ view: 'chat' }));
    expect(has(screen, 'body terminal')).toBe(true);
  });
});
