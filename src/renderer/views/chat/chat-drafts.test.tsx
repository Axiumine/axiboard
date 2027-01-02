// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is typed in a session's Chat and not sent yet (chat-drafts.ts): the store, and the composer and the panel that keep their
// text in it, so that a view that goes away or another session in front does not take it.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./session-source', () => ({ useChatSession: () => ({ cli: 'Claude', isShell: false, running: true, activity: 'idle' }), sessionRuntime: () => 'claude' }));
vi.mock('./useChatTranscript', () => ({
  lastUserTime: () => undefined,
  useChatTranscript: () => ({ items: [], error: null, loading: false, earlier: 0, loadingEarlier: false, loadEarlier: () => {} }),
}));
vi.mock('./ChatView', () => ({ ChatView: () => null }));
vi.mock('./send-line', () => ({ sendLine: vi.fn(() => Promise.resolve()), sendEscape: vi.fn() }));

import { ChatComposer } from './ChatComposer';
import { ChatPanel } from './ChatPanel';
import { dropChatDraft, getChatDraft, rekeyChatDraft, setChatDraft, subscribeChatDrafts } from './chat-drafts';
import { sendLine } from './send-line';

const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Claude' });

beforeEach(() => {
  // The composer reads the Attachments switch.
  Object.assign(window, { api: { getSetting: () => Promise.resolve(null), onGlobalSettingsChanged: () => {}, claimPrompt: () => Promise.resolve({ waiting: null }) } });
  for (const id of ['a', 'b', 'new']) dropChatDraft(id);
});
afterEach(cleanup);

describe('the drafts', () => {
  test('are kept by session, and a session with none has an empty text', () => {
    expect(getChatDraft('a')).toBe('');
    setChatDraft('a', 'hello');
    setChatDraft('b', 'world');
    expect([getChatDraft('a'), getChatDraft('b')]).toEqual(['hello', 'world']);
  });

  test('an empty text forgets the draft', () => {
    const heard = vi.fn();
    const stop = subscribeChatDrafts(heard);
    setChatDraft('a', 'text');
    setChatDraft('a', '');
    expect(getChatDraft('a')).toBe('');
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    setChatDraft('a', 'again');
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('go with a session that gets another id, and leave a draft the new id already has', () => {
    setChatDraft('a', 'typed under the temporary id');
    rekeyChatDraft('a', 'new');
    expect([getChatDraft('a'), getChatDraft('new')]).toEqual(['', 'typed under the temporary id']);
    setChatDraft('b', 'typed under another id');
    rekeyChatDraft('b', 'new');
    expect([getChatDraft('b'), getChatDraft('new')]).toEqual(['', 'typed under the temporary id']);
    const heard = vi.fn();
    const stop = subscribeChatDrafts(heard);
    rekeyChatDraft('a', 'new');
    rekeyChatDraft('new', 'new');
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  test('are dropped when the session is closed for good, and dropping what is not there says nothing', () => {
    setChatDraft('a', 'text');
    const heard = vi.fn();
    const stop = subscribeChatDrafts(heard);
    dropChatDraft('a');
    dropChatDraft('a');
    expect(getChatDraft('a')).toBe('');
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('the composer', () => {
  const composer = (sessionId: string) => <ChatComposer sessionId={sessionId} cli="Claude" running activity="idle" onOpenTerminal={() => {}} />;

  test('keeps what is typed when it goes away and comes back, and for each session apart', () => {
    const view = render(composer('a'));
    fireEvent.change(field(), { target: { value: 'for a' } });
    expect(getChatDraft('a')).toBe('for a');
    view.rerender(composer('b'));
    expect(field()).toHaveValue('');
    fireEvent.change(field(), { target: { value: 'for b' } });
    view.unmount();
    render(composer('a'));
    expect(field()).toHaveValue('for a');
  });

  test('forgets the text when it is sent', async () => {
    setChatDraft('a', 'send me  ');
    render(composer('a'));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await act(async () => {});
    expect(sendLine).toHaveBeenCalledWith('a', 'send me');
    expect(getChatDraft('a')).toBe('');
    expect(field()).toHaveValue('');
  });

  test('follows a draft that is moved to its new id while it shows', () => {
    setChatDraft('a', 'before');
    render(composer('new'));
    expect(field()).toHaveValue('');
    act(() => rekeyChatDraft('a', 'new'));
    expect(field()).toHaveValue('before');
  });
});

describe('the panel', () => {
  test('keeps what is typed when no session is selected for a while, and when another one is shown', () => {
    const view = render(<ChatPanel sessionId="a" onOpenTerminal={() => {}} />);
    fireEvent.change(field(), { target: { value: 'half a thought' } });
    view.rerender(<ChatPanel sessionId={null} onOpenTerminal={() => {}} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    view.rerender(<ChatPanel sessionId="b" onOpenTerminal={() => {}} />);
    expect(field()).toHaveValue('');
    view.rerender(<ChatPanel sessionId="a" onOpenTerminal={() => {}} />);
    expect(field()).toHaveValue('half a thought');
  });
});
