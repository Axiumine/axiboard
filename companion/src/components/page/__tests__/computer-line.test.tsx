// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Text } from 'react-native';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import { PhoneHeader } from '@/components/project/PhoneHeader';
import { UnderHeader } from '../ComputerLine';

// The thin line of the computer in use: under the header of the pages inside, and in the one of a project.

let mockDesktop: object | null = { name: 'Studio' };
let mockInBar = false;
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
const mockNote = jest.fn();
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ router: { canGoBack: () => mockCanGoBack, back: () => mockBack(), replace: (to: string) => mockReplace(to), push: () => undefined } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/computer/StatusBar', () => ({ useStatusBarShown: () => mockInBar }));
jest.mock('@/needs/home', () => ({ homeHref: '/home' }));
jest.mock('@/notes/panel', () => ({ openNote: (id: string) => mockNote(id) }));
jest.mock('@/store/connection', () => ({ useConnection: (pick: (state: object) => unknown) => pick({ desktop: mockDesktop, status: { state: 'online' } }) }));
jest.mock('../ComputerSheet', () => ({ ComputerSheet: () => null }));
jest.mock('../HeaderFigures', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text: Shown } = jest.requireActual<typeof import('react-native')>('react-native');
  return { HeaderFigures: () => createElement(Shown, null, 'figures') };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockDesktop = { name: 'Studio' };
  mockInBar = false;
  mockCanGoBack = true;
});
afterEach(unmountAll);

const page = (
  <UnderHeader>
    <Text>page</Text>
  </UnderHeader>
);

describe('the line under a header', () => {
  it('is over the page, with the computer and its figures', async () => {
    expect(textsOf(await show(page))).toEqual(['Studio', 'figures', 'page']);
  });

  it('is not there where the status bar is, nor with no computer', async () => {
    mockInBar = true;
    expect(textsOf(await show(page))).toEqual(['page']);
    mockInBar = false;
    mockDesktop = null;
    expect(textsOf(await show(page))).toEqual(['page']);
  });
});

describe("a project's header", () => {
  const project = { id: 'p1', name: 'Website', folders: ['a', 'b'] };
  const act = { onFolders: jest.fn(), onActions: jest.fn(), onNewSession: jest.fn(), onSessionActions: jest.fn() };

  it('has the line, and every button it had', async () => {
    const screen = await show(<PhoneHeader project={project} {...act} />);
    expect(textsOf(screen)).toEqual(['Website', '2', 'Studio', 'figures']);
    for (const label of ['Back', 'Folders, 2 attached', 'Note', 'New session', 'Session actions']) expect(await pressLabel(screen, label)).toBe(true);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockNote).toHaveBeenCalledWith('p1');
    for (const done of [act.onFolders, act.onNewSession, act.onSessionActions]) expect(done).toHaveBeenCalledTimes(1);
    expect(act.onActions).not.toHaveBeenCalled();
  });

  it("has the project's actions away from a session, and goes home when nothing is behind it", async () => {
    mockCanGoBack = false;
    mockInBar = true;
    const screen = await show(<PhoneHeader project={project} onFolders={act.onFolders} onActions={act.onActions} />);
    expect(textsOf(screen)).toEqual(['Website', '2']);
    expect(await pressLabel(screen, 'New session')).toBe(false);
    expect(await pressLabel(screen, 'Project actions')).toBe(true);
    expect(await pressLabel(screen, 'Back')).toBe(true);
    expect(act.onActions).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/home');
  });
});
