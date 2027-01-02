// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { OverviewPage } from '@/components/sessions/OverviewPage';
import { patchViewPrefs, viewPrefsFrom } from '@/sessions/list-prefs';
import type { Session } from '@/sessions/model';

// A terminal enlarged from its card: over the whole page, above the keyboard, and back to the cards.

let mockModel: unknown;
const mockAbove = jest.fn();
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('react-native-keyboard-controller', () => ({
  KeyboardAvoidingView: ({ children, ...props }: { children?: React.ReactNode }) => {
    mockAbove(props);
    return children;
  },
}));
jest.mock('@/sessions/useSessionListModel', () => ({ useSessionListModel: () => mockModel }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/SessionActions', () => ({ SessionActions: () => null }));
jest.mock('@/components/TerminalView', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return { TerminalView: ({ sessionId }: { sessionId: string }) => react.createElement('terminal', { accessibilityLabel: `terminal ${sessionId}` }) };
});
jest.mock('@/sessions/previews', () => ({ useSessionPreviews: () => new Map(), previewText: () => null }));
jest.mock('../Groups', () => ({ GroupHeader: () => null, GroupMenu: () => null }));
jest.mock('../ListControls', () => ({ ListControls: () => null }));
jest.mock('../OverviewHeader', () => ({ OverviewHeader: () => null }));
jest.mock('../StateChips', () => ({ useStateChips: (groups: unknown) => ({ shown: groups, chips: null }) }));
jest.mock('../OverviewCard', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return { OverviewCard: ({ session, onMaximize }: { session: Session; onMaximize: (session: Session) => void }) => react.createElement('card', { accessibilityLabel: 'Maximize', onPress: () => onMaximize(session) }) };
});

const session: Session = { sessionId: 's1', projectPath: '/demo/shop', name: 'Fix the cart' };
const card = { id: 's1', session, live: true, earlier: [] };

beforeEach(() => {
  newDesktop();
  mockAbove.mockClear();
  mockModel = {
    applied: patchViewPrefs(viewPrefsFrom(undefined), {}, 'all'),
    update: () => {},
    online: true,
    inProject: false,
    data: { ready: true, loading: false, facts: { projects: [], live: {}, notices: { attention: new Set(), ready: new Set() } }, sessions: [session], refetch: async () => {} },
    search: { searching: false },
    list: { groups: [{ key: 'all', kind: 'none', cards: [card], older: [] }] },
    resort: () => {},
    open: () => {},
    resume: async () => {},
    setExpanded: () => {},
  };
});
afterEach(unmountAll);

describe('a terminal enlarged from its card', () => {
  it('takes the page above the keyboard, says so, and gives the page back', async () => {
    const onWhole = jest.fn();
    const screen = await show(<OverviewPage byChips controls={false} onWhole={onWhole} />);
    expect(onWhole.mock.calls).toEqual([[false]]);
    expect(await pressLabel(screen, 'Maximize')).toBe(true);
    expect(onWhole).toHaveBeenLastCalledWith(true);
    expect(textsOf(screen)).toContain('Fix the cart');
    expect(screen.container.queryAll((node) => node.props.accessibilityLabel === 'terminal s1')).toHaveLength(1);
    // The library measures where the page is: the bar of the tabs is under it.
    expect(mockAbove).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'padding', automaticOffset: true }));
    expect(await pressLabel(screen, 'Back to the cards')).toBe(true);
    expect(onWhole).toHaveBeenLastCalledWith(false);
  });

  it('is still over the page that a turn of the phone builds', async () => {
    const screen = await show(<OverviewPage byChips controls={false} />);
    await pressLabel(screen, 'Maximize');
    await screen.again(<></>);
    await screen.again(<OverviewPage beside />);
    expect(screen.container.queryAll((node) => node.props.accessibilityLabel === 'terminal s1')).toHaveLength(1);
    expect(await pressLabel(screen, 'Back to the cards')).toBe(true);
  });
});
