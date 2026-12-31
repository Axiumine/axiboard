// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { openSessionWithWords } from '@/agents/composer';
import { SessionWindow } from '../SessionWindow';

const mockSetView = jest.fn();
const mockRemember = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@/store/connection', () => ({ useConnection: { getState: () => ({ viewing: 's1', setForeground: () => {} }) } }));
jest.mock('@/components/session/SessionBody', () => ({ SessionBody: () => null }));
jest.mock('@/components/session/SessionHeader', () => ({ SessionHeader: () => null }));
jest.mock('@/components/session/useSessionData', () => ({
  useSessionData: () => ({ sessionId: 's1', session: null, isTerminal: false, running: false }),
  useSessionView: () => ({ view: 'terminal', showView: mockSetView, terminalOpened: true }),
}));
jest.mock('@/components/SessionActions', () => ({ SessionActions: () => null }));
jest.mock('@/notifications/front', () => ({ inFront: () => true, onFront: () => () => {} }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => () => {} }));
jest.mock('@/sessions/session-view', () => ({ useOpeningView: () => ({ opening: 'terminal', remember: mockRemember }) }));
jest.mock('@/split/useSplitMenu', () => ({ useSplitMenu: () => ({ options: [], sheet: null, add: null }) }));
jest.mock('@/sessions/viewing', () => ({ useViewing: () => () => {} }));
jest.mock('@/shell/touch', () => ({ onTouch: () => ({}) }));
jest.mock('../session-windows', () => ({ useSessionInWindow: () => {} }));

describe('a session in a window of its own', () => {
  it('turns to its Chat when words are put there to be read', async () => {
    await act(async () => createRoot().render(<SessionWindow sessionId="s1" />));
    expect(mockSetView).not.toHaveBeenCalled();
    await act(async () => openSessionWithWords('s1', 'Ask Reviewer.'));
    expect(mockSetView).toHaveBeenCalledWith('chat');
    expect(mockRemember).toHaveBeenCalledWith('chat');
    expect(mockPush).not.toHaveBeenCalled();
  });
});
