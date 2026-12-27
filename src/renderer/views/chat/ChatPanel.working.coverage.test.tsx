// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How long the session has worked, as the panel hands it to the composer: it counts from the user's last message,
// ticks each second while the session is busy, and stops when it is not.
// Run: npx vitest run src/renderer/views/chat/ChatPanel.working.coverage.test.tsx
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const session = { cli: 'Claude', isShell: false, running: true, activity: 'busy' as 'busy' | 'idle' | 'attention' };
let lastUser: number | undefined;
vi.mock('./session-source', () => ({ useChatSession: () => session }));
vi.mock('./useChatTranscript', () => ({
  lastUserTime: () => lastUser,
  useChatTranscript: () => ({ items: [], error: '', loading: false, earlier: 0, loadingEarlier: false, loadEarlier: undefined }),
}));
vi.mock('./ChatView', () => ({ ChatView: () => <div data-testid="view" /> }));
vi.mock('./ChatComposer', () => ({ ChatComposer: ({ working }: { working?: string }) => <div data-testid="composer">{working ?? 'no time'}</div> }));

import { ChatPanel } from './ChatPanel';

beforeEach(() => {
  // The panel reads the Syntax highlighting switch.
  Object.assign(window, { api: { getSetting: () => new Promise(() => {}), onGlobalSettingsChanged: () => {} } });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-07T10:00:10Z'));
  session.activity = 'busy';
  lastUser = Date.parse('2026-12-07T10:00:00Z');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('counts the time since the last message and ticks each second while busy', () => {
  render(<ChatPanel sessionId="s1" onOpenTerminal={() => {}} />);
  expect(screen.getByTestId('composer')).toHaveTextContent('10s');
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByTestId('composer')).toHaveTextContent('11s');
});

test('a session that is not busy has no time and no timer, and a busy one with no message of the user has none either', () => {
  session.activity = 'idle';
  const { rerender } = render(<ChatPanel sessionId="s1" onOpenTerminal={() => {}} />);
  expect(screen.getByTestId('composer')).toHaveTextContent('no time');
  expect(vi.getTimerCount()).toBe(0);
  session.activity = 'busy';
  lastUser = undefined;
  rerender(<ChatPanel sessionId="s1" onOpenTerminal={() => {}} />);
  expect(screen.getByTestId('composer')).toHaveTextContent('no time');
});

test('the timer stops when the panel leaves', () => {
  const { unmount } = render(<ChatPanel sessionId="s1" onOpenTerminal={() => {}} />);
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
