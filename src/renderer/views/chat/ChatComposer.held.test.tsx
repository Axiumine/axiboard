// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Nothing is sent from the Chat while the CLI shows a menu in place of its prompt: Enter would answer it.
// Run: npx vitest run src/renderer/views/chat/ChatComposer.held.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openSessions, sessionMap } from '../../app/shell/state';
import { unchecked } from '../../../../testing/stand-in';
import { codexScreen, MENU, PROMPT } from '../../../../testing/codex-screen';
import { ChatComposer } from './ChatComposer';
import { dropChatDraft, getChatDraft } from './chat-drafts';
import { takeChatFocus, wantChatFocus } from './chat-focus';

type Entry = typeof openSessions extends Map<string, infer E> ? E : never;
const api = { sendInput: vi.fn(), claimPrompt: vi.fn(() => Promise.resolve({ waiting: null })), getSetting: vi.fn(() => Promise.resolve(null)), onGlobalSettingsChanged: vi.fn() };
const onOpenTerminal = vi.fn();

const show = (rows: string[], inMenu = false) => openSessions.set('s1', unchecked<Entry>({ terminal: codexScreen(rows, inMenu) }));
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Codex' });

beforeEach(() => {
  Object.defineProperty(window, 'api', { value: api, configurable: true, writable: true });
  sessionMap().set('s1', { sessionId: 's1', runtime: 'codex' });
});
afterEach(() => {
  cleanup();
  openSessions.clear();
  sessionMap().delete('s1');
  dropChatDraft('s1');
  vi.clearAllMocks();
});

async function view() {
  render(<ChatComposer sessionId="s1" cli="Codex" running activity="idle" onOpenTerminal={onOpenTerminal} />);
  await act(async () => {});
}

test('with a menu on screen Enter keeps the message and says why; with the prompt back it goes', async () => {
  show(MENU, true);
  await view();
  fireEvent.change(field(), { target: { value: 'hello' } });
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(api.sendInput).not.toHaveBeenCalled();
  expect(getChatDraft('s1')).toBe('hello');
  expect(screen.getByRole('alert').textContent).toContain('Codex is asking something in the terminal');
  fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
  expect(onOpenTerminal).toHaveBeenCalled();
  show(PROMPT);
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await act(async () => {});
  expect(api.sendInput).toHaveBeenCalledWith('s1', 'hello');
  expect(screen.queryByRole('alert')).toBeNull();
  // Not left pending: it would fire with the page gone.
  await vi.waitFor(() => expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r'));
});

test('a menu that came while the prompt was looked at holds the message too', async () => {
  show(PROMPT);
  await view();
  api.claimPrompt.mockImplementationOnce(() => {
    show(MENU, true);
    return Promise.resolve({ waiting: null });
  });
  fireEvent.change(field(), { target: { value: 'hello' } });
  await act(() => {
    fireEvent.keyDown(field(), { key: 'Enter' });
    return Promise.resolve();
  });
  expect(api.sendInput).not.toHaveBeenCalled();
  expect(getChatDraft('s1')).toBe('hello');
  expect(screen.getByRole('alert').textContent).toContain('Codex is asking something in the terminal');
});

test('the notice goes when the message changes', async () => {
  show(MENU, true);
  await view();
  fireEvent.change(field(), { target: { value: 'hello' } });
  fireEvent.keyDown(field(), { key: 'Enter' });
  fireEvent.change(field(), { target: { value: 'hello there' } });
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a focus asked for before the box was drawn is taken by it', async () => {
  wantChatFocus('s1');
  await view();
  expect(document.activeElement).toBe(field());
  expect(takeChatFocus('s1')).toBe(false);
});
