// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { desktop, hook, newDesktop, unmountAll } from '@/agents/testing/desktop';
import { usePaletteCommands } from '../commands';

const mockPush = jest.fn();
let mockSessions: object[] = [];
const mockRun = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to), canGoBack: () => false, navigate: jest.fn() } }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/agents/actions/useActionCommands', () => ({ useActionCommands: () => [{ id: 'action', label: 'An action', group: 'Agents', run: mockRun }] }));
jest.mock('@/agents/away/useAwayCommands', () => ({ useAwayCommands: () => [{ id: 'away', label: 'Away', group: 'Agents', run: mockRun }] }));
jest.mock('@/agents/roster/useAgentJumps', () => ({ useAgentJumps: () => [{ id: 'jump', label: 'Go to agent Reviewer', group: 'Agents', run: mockRun }] }));
jest.mock('@/components/AppTabBar', () => ({ useAppTabs: () => [] }));
jest.mock('@/components/settings/SettingsSearch', () => ({ useSettingsEntries: () => ({ entries: [] }) }));
jest.mock('@/notifications/dialogs', () => ({ useCenterDialogs: {} }));
jest.mock('@/projects/open-session', () => ({ openSessionFromTabs: jest.fn() }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: undefined }) }));
jest.mock('@/settings/queries', () => ({ useGlobalSettings: () => ({}) }));
jest.mock('@/settings/tabs', () => ({ settingsTabs: () => [] }));
jest.mock('@/sessions/useListData', () => ({ useListData: () => ({ sessions: mockSessions, facts: { live: { s1: { exited: false }, s2: { exited: false }, s3: { exited: true } } } }) }));

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  mockSessions = [];
});
afterEach(unmountAll);

const ids = (commands: { id: string }[]) => commands.map((one) => one.id);

describe('the palette and the agents', () => {
  it('offers Agents and Ask an agent as far as the computer goes', async () => {
    desktop.methods = new Set(['get-agents', 'prepare-agent-ask']);
    const palette = await hook(() => usePaletteCommands());
    expect(ids(palette.current.commands)).toEqual(expect.arrayContaining(['app:agents', 'app:ask', 'action', 'away']));
    expect(ids(palette.current.jumps)).toContain('jump');
    palette.current.commands.find((one) => one.id === 'app:ask')!.run();
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/ask', params: {} });
  });

  it('offers neither with an older computer', async () => {
    desktop.methods.clear();
    const palette = await hook(() => usePaletteCommands());
    expect(ids(palette.current.commands)).not.toContain('app:agents');
    expect(ids(palette.current.commands)).not.toContain('app:ask');
  });

  it("finds an open session by its agent's name", async () => {
    mockSessions = [
      { sessionId: 's1', name: 'Basket', agentName: 'Reviewer' },
      { sessionId: 's2', name: 'Plain' },
      { sessionId: 's3', name: 'Ended', agentName: 'Reviewer' },
    ];
    const palette = await hook(() => usePaletteCommands());
    expect(palette.current.sessions.map((one) => one.label)).toEqual(['Basket · Reviewer', 'Plain']);
  });
});
