// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A message of the Chat while the prompt of the terminal holds text that was not sent: it is shown over the box, and the
// message goes with it, without it, or not now.
// Run: npx vitest run src/renderer/views/chat/ChatComposer.waiting.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { openSessions } from '../../app/shell/state';
import { ChatComposer } from './ChatComposer';
import { dropChatDraft, getChatDraft, getChatFiles, setChatDraft, setChatFiles } from './chat-drafts';
import { getAsking, mayMessage } from './prompt-waiting';

type Claimed = { waiting: { text: string; canDrop: boolean } | null };
type Entry = typeof openSessions extends Map<string, infer E> ? E : never;

const api = {
  sendInput: vi.fn(),
  claimPrompt: vi.fn<(sessionId: string, seen: string | null, drop: boolean) => Promise<Claimed>>(),
  getSetting: vi.fn(() => Promise.resolve(null)),
  onGlobalSettingsChanged: vi.fn(),
};

const REVIEW: Claimed = { waiting: { text: 'Review comments on the code', canDrop: true } };

beforeEach(() => {
  Object.defineProperty(window, 'api', { value: api, configurable: true, writable: true });
  api.claimPrompt.mockImplementation((_id, seen) => Promise.resolve(seen === null ? REVIEW : { waiting: null }));
});
afterEach(() => {
  cleanup();
  dropChatDraft('s1');
  vi.useRealTimers();
  vi.clearAllMocks();
});

const press = (name: string): Promise<void> =>
  act(() => {
    fireEvent.click(screen.getByRole('button', { name }));
    return Promise.resolve();
  });

async function asked(text = 'hi there') {
  setChatDraft('s1', text);
  render(<ChatComposer sessionId="s1" cli="Claude" running activity="idle" onOpenTerminal={vi.fn()} />);
  await act(async () => {});
  await press('Send');
  expect(screen.getByRole('alert')).toHaveTextContent('Review comments on the code');
  expect(api.sendInput).not.toHaveBeenCalled();
}

test('Send both sends the message after what waits, once, however often Send was pressed', async () => {
  await asked();
  await press('Send');
  expect(api.claimPrompt).toHaveBeenCalledTimes(1);
  await press('Send both');
  expect(api.claimPrompt).toHaveBeenLastCalledWith('s1', 'Review comments on the code', false);
  expect(callsOf(api.sendInput)[0]).toEqual(['s1', 'hi there']);
  expect(getChatDraft('s1')).toBe('');
  expect(screen.queryByRole('alert')).toBeNull();
  await vi.waitFor(() => expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r'));
});

test('Send only mine asks for what waits to be taken out first', async () => {
  await asked();
  // Written while it is asked: it stays in the box.
  act(() => {
    setChatDraft('s1', 'hi there, and more');
  });
  await press('Send only mine');
  expect(api.claimPrompt).toHaveBeenLastCalledWith('s1', 'Review comments on the code', true);
  expect(getChatDraft('s1')).toBe(', and more');
  await vi.waitFor(() => expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r'));
});

test('Not now leaves the message in the box and types nothing', async () => {
  await asked();
  await press('Not now');
  expect(api.sendInput).not.toHaveBeenCalled();
  expect(getChatDraft('s1')).toBe('hi there');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('with the text of the user there too, it cannot be taken out; a newer question takes the place of the old one', async () => {
  api.claimPrompt.mockResolvedValue({ waiting: { text: 'the review', canDrop: false } });
  setChatDraft('s1', 'hi');
  render(<ChatComposer sessionId="s1" cli="Claude" running activity="idle" onOpenTerminal={vi.fn()} />);
  await press('Send');
  expect(screen.queryByRole('button', { name: 'Send only mine' })).toBeNull();
  const first = getAsking('s1');
  let second = Promise.resolve(true);
  await act(() => {
    second = mayMessage('s1');
    return Promise.resolve();
  });
  expect(getAsking('s1')).not.toBe(first);
  await press('Not now');
  await expect(second).resolves.toBe(false);
  expect(api.sendInput).not.toHaveBeenCalled();
});

test('an answer counts only for what is still in the box: a message changed or a session ended sends and takes out nothing', async () => {
  await asked('delete the files');
  act(() => {
    setChatDraft('s1', 'list the files');
  });
  await press('Send only mine');
  expect(api.claimPrompt).toHaveBeenCalledTimes(1);
  expect(api.sendInput).not.toHaveBeenCalled();
  expect(getChatDraft('s1')).toBe('list the files');
  await press('Send');
  openSessions.set('s1', unchecked<Entry>({ closed: true }));
  await press('Send both');
  expect(api.claimPrompt).toHaveBeenCalledTimes(2);
  expect(api.sendInput).not.toHaveBeenCalled();
  expect(getChatDraft('s1')).toBe('list the files');
  openSessions.clear();
});

test('a box changed while the prompt is looked at keeps what it holds now, once the message went', async () => {
  api.claimPrompt.mockImplementationOnce(() => {
    setChatDraft('s1', 'another thing');
    return Promise.resolve({ waiting: null });
  });
  setChatDraft('s1', 'hi');
  render(<ChatComposer sessionId="s1" cli="Claude" running activity="idle" onOpenTerminal={vi.fn()} />);
  await press('Send');
  expect(callsOf(api.sendInput)[0]).toEqual(['s1', 'hi']);
  expect(getChatDraft('s1')).toBe('another thing');
  await vi.waitFor(() => expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r'));
});

test('with files attached, an answer counts while they are all still there', async () => {
  setChatFiles('s1', { items: [{ id: 'one', name: 'a.png', path: '/srv/a.png' }], error: '' });
  await asked();
  await press('Send both');
  expect(callsOf(api.sendInput).length).toBeGreaterThan(0);
  expect(getChatFiles('s1').items).toEqual([]);
  await vi.waitFor(() => expect(api.sendInput).toHaveBeenLastCalledWith('s1', '\r'));
});
