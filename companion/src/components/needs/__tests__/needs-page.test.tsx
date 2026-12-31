// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { useOneList } from '@/projects/one-list';
import { OneListControls } from '@/components/projects/OneListControls';
import { NeedsPage } from '../NeedsPage';
import { SideNeeds } from '../SideNeeds';

// The first page of a phone and the controls of its one list, drawn against a made-up computer.

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onComputerChange: () => () => {}, onDesktopEvent: () => () => {} }));
jest.mock('@/components/page/PageHeader', () => ({ PageHeader: () => null }));
jest.mock('@/components/page/NewSessionFab', () => ({ NewSessionFab: () => null }));
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/SessionActions', () => ({ SessionActions: () => null }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/processes/session-memory', () => ({ useSessionMemory: () => new Map(), memoryFigure: () => null }));
jest.mock('../useNeedRun', () => ({ openSession: () => {} }));
jest.mock('@/layout/shown', () => ({ useShown: () => true }));
jest.mock('expo-router', () => ({ router: { push: () => {} } }));
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('@/components/needs/NeedList', () => ({ NeedList: () => null }));
jest.mock('@/components/needs/OfflineCard', () => ({ OfflineCard: () => null }));
jest.mock('@/components/SessionRow', () => ({ SessionRow: () => null }));
jest.mock('@/confirmations/queries', () => ({ useConfirmations: () => [] }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [] }, refetch: async () => {} }), useMinute: () => 0 }));
jest.mock('@/session-extras/list', () => ({ useKnowsPullRequests: () => false }));

beforeEach(() => {
  newDesktop();
  desktop.answers['get-projects'] = () => [];
  Object.assign(desktop.state, { live: {}, notices: { ready: new Set(), attention: new Set() } });
});
afterEach(unmountAll);

describe('Needs you', () => {
  it('says that nothing waits', async () => {
    const renderer = await show(<NeedsPage />);
    expect(textsOf(renderer)).toContain('Nothing needs you.');
    expect(asked('get-projects')).toHaveLength(1);
  });

  it('says what it cannot show while the computer is not reached', async () => {
    desktop.state.status = { state: 'offline' };
    Object.assign(desktop.state, { desktop: { deviceId: 'other', name: 'Studio' } });
    const renderer = await show(<NeedsPage />);
    expect(textsOf(renderer).join(' ')).not.toContain('Nothing needs you.');
  });
});

describe('the controls of the one list', () => {
  it('switches the view and hides the projects without sessions', async () => {
    const renderer = await show(<OneListControls query="" onQuery={() => {}} empty={2} />);
    expect(textsOf(renderer)).toEqual(expect.arrayContaining(['By project', 'All sessions', 'Projects without sessions']));
    await pressLabel(renderer, 'Projects without sessions');
    expect(useOneList.getState().showsEmpty).toBe(false);
  });
});

describe('Needs you beside a sidebar', () => {
  it('has no block while nothing waits', async () => {
    const renderer = await show(<SideNeeds />);
    expect(textsOf(renderer)).toEqual([]);
  });
});
