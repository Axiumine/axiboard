// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers given in the Chat: a question's options and its Submit, a plan's Approve and Change plan, and what
// they type into the session (the keys themselves: test/chat-answer-keys.test.js).
// Run: npx vitest run src/renderer/views/chat/chat-answers.test.tsx
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { partly } from '../../../../testing/stand-in';
import { ChatView } from './ChatView';
import { QuestionCardsContext } from './QuestionCard';
import { SessionKeysContext, useSessionKeys } from './session-keys';

const QUESTIONS = [
  { question: 'Which database?', header: 'Storage', options: [{ label: 'SQLite', description: 'One file' }, { label: 'Postgres' }] },
  { question: 'Which checks?', multiSelect: true, options: [{ label: 'Lint' }, { label: 'Tests' }] },
];
const ask = (id = 'q1', questions = QUESTIONS): ChatItem => ({ kind: 'tool', id, name: 'AskUserQuestion', summary: '', input: { questions } });
const plan: ChatItem = { kind: 'tool', id: 'p1', name: 'ExitPlanMode', summary: '', input: { plan: '# Ship it' } };

const type = vi.fn();
const openTerminal = vi.fn();
// Not `active`: the session was looked at, so nothing marks it as waiting.
const view = (items: ChatItem[]) =>
  render(
    <QuestionCardsContext.Provider value={{ running: true, openTerminal }}>
      <SessionKeysContext.Provider value={type}>
        <ChatView items={items} error="" busy={false} active={false} sessionId="s1" />
      </SessionKeysContext.Provider>
    </QuestionCardsContext.Provider>,
  );
const button = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  type.mockClear();
  openTerminal.mockClear();
  window.api = partly<typeof window.api>({ getSetting: () => Promise.resolve({ promptNavigation: false }), onGlobalSettingsChanged: () => () => {} });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('a question', () => {
  test('is answered by picking options, and submitted once every question has an answer', () => {
    view([ask()]);
    expect(button('Submit')).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Postgres/ }));
    expect(screen.getByRole('radio', { name: /Postgres/ })).toBeChecked();
    expect(button('Submit')).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Lint/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Write your answer: Which checks?' }), { target: { value: 'Docs' } });
    fireEvent.click(button('Submit'));
    expect(type).toHaveBeenCalledExactlyOnceWith(['\x1b[D', '\x1b[D', '2', '1', '\x1b[A', '\x1b[200~Docs\x1b[201~', '\r', '\r', '1']);
    expect(button('Sent')).toBeDisabled();
    expect(screen.getByRole('radio', { name: /SQLite/ })).toBeDisabled();
    fireEvent.click(button('Answer in terminal'));
    expect(openTerminal).toHaveBeenCalledTimes(1);
  });

  test('of two that wait, only the one in the prompt is answered here', () => {
    view([ask('q1', QUESTIONS.slice(0, 1)), ask('q2', QUESTIONS.slice(1))]);
    expect(screen.getAllByRole('button', { name: 'Submit' })).toHaveLength(1);
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('a plan', () => {
  test('is approved with a click', () => {
    view([plan]);
    fireEvent.click(button('Approve'));
    expect(type).toHaveBeenCalledExactlyOnceWith(['1']);
    expect(button('Sent')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Change plan' })).toBeNull();
  });

  test('is sent back with what to change, with the button or with Enter', () => {
    const keys = ['\x1b[A', '\x1b[200~Use Postgres\x1b[201~', '\r'];
    view([plan]);
    fireEvent.click(button('Change plan'));
    fireEvent.click(button('Cancel'));
    fireEvent.click(button('Change plan'));
    const field = screen.getByRole('textbox', { name: 'What to change in the plan' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(button('Send changes')).toBeDisabled();
    fireEvent.change(field, { target: { value: 'Use Postgres' } });
    fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
    expect(type).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(type).toHaveBeenCalledExactlyOnceWith(keys);
    cleanup();
    view([plan]);
    fireEvent.click(button('Change plan'));
    fireEvent.change(screen.getByRole('textbox', { name: 'What to change in the plan' }), { target: { value: 'Use Postgres' } });
    fireEvent.click(button('Send changes'));
    expect(type).toHaveBeenLastCalledWith(keys);
  });
});

test('only a running session of Claude Code is typed into, a key at a time', async () => {
  vi.useFakeTimers();
  const sendInput = vi.fn<(id: string, data: string) => void>();
  window.api = partly<typeof window.api>({ sendInput });
  const keysFor = (id: string | null, cli: string, running: boolean) => renderHook(() => useSessionKeys(id, { cli, running })).result.current;
  expect(keysFor(null, 'Claude', true)).toBeNull();
  expect(keysFor('s1', 'OpenCode', true)).toBeNull();
  expect(keysFor('s1', 'Claude', false)).toBeNull();
  keysFor('s1', 'Claude', true)?.(['1', '\r']);
  expect(sendInput).toHaveBeenCalledExactlyOnceWith('s1', '1');
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(sendInput).toHaveBeenCalledTimes(2);
  expect(sendInput).toHaveBeenLastCalledWith('s1', '\r');
});
