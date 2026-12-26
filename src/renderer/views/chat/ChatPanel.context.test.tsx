// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The context of the session above its chat (ui/ContextMeter.tsx in ChatPanel.tsx).
import { act, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

vi.mock('./session-source', () => ({ useChatSession: () => ({ cli: 'Codex', isShell: false, running: true, activity: 'idle' }) }));
vi.mock('./useChatTranscript', () => ({ lastUserTime: () => undefined, useChatTranscript: () => ({ items: [] }) }));
vi.mock('./ChatView', () => ({ ChatView: () => <div className="chat-view" /> }));
vi.mock('./ChatComposer', () => ({ ChatComposer: () => null }));

import { setSessionContext } from '../../state/session-context';
import { ChatPanel } from './ChatPanel';

test('the context of the session stands above the conversation, only while it is known', () => {
  // The panel reads the Syntax highlighting switch.
  Object.assign(window, { api: { getSetting: () => new Promise(() => {}), onGlobalSettingsChanged: () => {} } });
  const { container } = render(<ChatPanel sessionId="s1" onOpenTerminal={vi.fn()} />);
  expect(container.querySelector('.context-meter')).toBeNull();
  act(() => setSessionContext('s1', { tokens: 142_000, window: 258_000 }));
  const meter = screen.getByRole('img', { name: 'Context: 142k of 258k tokens (55%)' });
  expect(container.querySelector('.chat-panel')?.firstElementChild).toBe(meter);
  expect(meter.textContent).toBe('Context: 142k of 258k tokens (55%)');
  act(() => setSessionContext('s1', null));
  expect(container.querySelector('.context-meter')).toBeNull();
});
