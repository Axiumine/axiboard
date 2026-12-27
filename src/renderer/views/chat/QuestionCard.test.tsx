// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The question card in the Chat: what it shows while the session waits and once answered or cancelled, the way to
// the terminal (nothing is sent to the CLI), and Settings › Features turning it off.
// Run: npx vitest run src/renderer/views/chat/QuestionCard.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { foldSegments } from './chat-find';
import { ChatView } from './ChatView';
import { partly } from '../../../../testing/stand-in';
import { QuestionCardsContext } from './QuestionCard';

let session: { cli: string; isShell: boolean; running: boolean; activity: 'attention' | 'idle' };
let items: ChatItem[];
vi.mock('./session-source', () => ({ useChatSession: () => session }));
vi.mock('./useChatTranscript', () => ({
  lastUserTime: () => undefined,
  useChatTranscript: () => ({ items, error: '', loading: false, earlier: 0, loadingEarlier: false, loadEarlier: undefined }),
}));
vi.mock('./ChatComposer', () => ({ ChatComposer: () => null }));

import { ChatPanel } from './ChatPanel';

const INPUT = { questions: [{ question: 'Which database?', header: 'Storage', options: [{ label: 'SQLite', description: 'One file' }, { label: 'Postgres' }] }] };
const ask = (result?: string, error?: boolean): ChatItem => ({ kind: 'tool', id: 'q1', name: 'AskUserQuestion', summary: '', input: INPUT, ...(result === undefined ? {} : { result, error: !!error }) });
const read: ChatItem = { kind: 'tool', id: 'r1', name: 'Read', summary: '/a', input: {}, result: 'x' };

const openTerminal = vi.fn();
const view = (list: ChatItem[], running = true) =>
  render(
    <QuestionCardsContext.Provider value={{ running, openTerminal }}>
      <ChatView items={list} error="" busy={false} active={false} sessionId="s1" />
    </QuestionCardsContext.Provider>,
  );

beforeEach(() => {
  session = { cli: 'Claude', isShell: false, running: true, activity: 'attention' };
  items = [ask()];
  openTerminal.mockClear();
  // The view reads the switch of its Previous and Next prompt: off here (PromptNav.test.tsx has them).
  window.api = partly<typeof window.api>({ getSetting: () => Promise.resolve({ promptNavigation: false }), onGlobalSettingsChanged: () => () => {} });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

describe('the question card', () => {
  test('while the session waits it lists the numbered options and leads to the terminal', () => {
    view([read, ask()]);
    expect(screen.getByText('Question')).toBeInTheDocument();
    expect(screen.getByText('Waiting for your answer')).toBeInTheDocument();
    expect(screen.getByText('Storage')).toBeInTheDocument();
    expect(screen.getByText('Which database?')).toBeInTheDocument();
    expect(screen.getByText('One file')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['1.SQLiteOne file', '2.Postgres']);
    fireEvent.click(screen.getByRole('button', { name: 'Answer in terminal' }));
    expect(openTerminal).toHaveBeenCalledTimes(1);
  });

  test('a session that no longer runs shows no state and no button', () => {
    view([ask()], false);
    expect(screen.queryByText('Waiting for your answer')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Answer in terminal' })).toBeNull();
  });

  test('every open question keeps its state, whatever call follows it, until the conversation goes on', () => {
    const second: ChatItem = { kind: 'tool', id: 'q2', name: 'AskUserQuestion', summary: '', input: INPUT };
    const bash: ChatItem = { kind: 'tool', id: 'b1', name: 'Bash', summary: 'ls', input: {} };
    view([ask(), second, bash]);
    expect(screen.getAllByRole('button', { name: 'Answer in terminal' })).toHaveLength(2);
    cleanup();
    view([ask(), { kind: 'user', id: 'u', text: 'never mind' }]);
    expect(screen.queryByText('Waiting for your answer')).toBeNull();
  });

  test('once answered the choice is highlighted', () => {
    view([ask('"Which database?"="Postgres"')]);
    expect(screen.getByText('Answered')).toBeInTheDocument();
    expect(screen.getByText('Chosen').closest('li')).toHaveTextContent('Postgres');
    expect(screen.queryByRole('button', { name: 'Answer in terminal' })).toBeNull();
  });

  test('an answer written by hand, several questions and a multiple choice', () => {
    const input = { questions: [...INPUT.questions, { question: 'Extras?', multiSelect: true, options: [{ label: 'Logs' }] }] };
    view([{ kind: 'tool', id: 'q2', name: 'AskUserQuestion', summary: '', input, result: '"Which database?"="DuckDB", "Extras?"="Logs"' }]);
    expect(screen.getByText('Questions')).toBeInTheDocument();
    expect(screen.getByText('Your answer: DuckDB')).toBeInTheDocument();
    expect(screen.getByText('More than one can be chosen')).toBeInTheDocument();
    expect(screen.getByText('Chosen').closest('li')).toHaveTextContent('Logs');
  });

  test('a cancelled question is said so', () => {
    view([ask('The user dismissed this question', true)]);
    expect(screen.getByText('Cancelled')).toBeInTheDocument();
    expect(screen.queryByText('Chosen')).toBeNull();
  });

  test('the search finds nothing folded in a card, and does in the tool row without cards', () => {
    const rows = [{ kind: 'item' as const, id: 'q1', item: ask() }];
    expect(foldSegments(rows, true).has('q1')).toBe(false);
    expect(foldSegments(rows).has('q1')).toBe(true);
  });
});

describe('the question card in the Chat panel', () => {
  test('it waits although the session was looked at, so nothing marks it as waiting', async () => {
    session = { cli: 'Claude', isShell: false, running: true, activity: 'idle' };
    Object.assign(window, { api: { getSetting: () => Promise.resolve(null), onGlobalSettingsChanged: () => {} } });
    render(<ChatPanel sessionId="s1" onOpenTerminal={openTerminal} />);
    expect(await screen.findByText('Waiting for your answer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Answer in terminal' }));
    expect(openTerminal).toHaveBeenCalledTimes(1);
  });
});

describe('Settings › Features › Show agent questions as cards', () => {
  const panel = async (saved: unknown) => {
    const listeners: ((event: { settings: unknown }) => void)[] = [];
    Object.assign(window, {
      api: {
        getSetting: vi.fn(() => Promise.resolve(saved)),
        onGlobalSettingsChanged: vi.fn((callback: (typeof listeners)[number]) => {
          listeners.push(callback);
        }),
      },
    });
    const onOpenTerminal = vi.fn();
    render(<ChatPanel sessionId="s1" onOpenTerminal={onOpenTerminal} />);
    await act(async () => {
      await Promise.resolve();
    });
    return {
      onOpenTerminal,
      change: (settings: unknown) =>
        act(() => {
          for (const listener of listeners) listener({ settings });
        }),
    };
  };

  test('on unless turned off, and it follows a change of the setting', async () => {
    const { onOpenTerminal, change } = await panel(null);
    fireEvent.click(screen.getByRole('button', { name: 'Answer in terminal' }));
    expect(onOpenTerminal).toHaveBeenCalledTimes(1);
    change({ questionCards: false });
    expect(screen.queryByText('Question')).toBeNull();
    expect(screen.getByRole('button', { name: /^AskUserQuestion/ })).toBeInTheDocument();
    change({});
    expect(screen.getByText('Question')).toBeInTheDocument();
  });

  test('there are no cards until the setting is read, so turned off none shows', () => {
    Object.assign(window, { api: { getSetting: () => new Promise(() => {}), onGlobalSettingsChanged: () => {} } });
    render(<ChatPanel sessionId="s1" onOpenTerminal={openTerminal} />);
    expect(screen.queryByText('Question')).toBeNull();
  });

  test('a setting that cannot be read leaves the cards on', async () => {
    Object.assign(window, { api: { getSetting: () => Promise.reject(new Error('no')), onGlobalSettingsChanged: () => {} } });
    render(<ChatPanel sessionId="s1" onOpenTerminal={openTerminal} />);
    expect(await screen.findByText('Question')).toBeInTheDocument();
  });

  test('turned off, a question is the tool row, folded with its neighbours', async () => {
    items = [read, ask()];
    await panel({ questionCards: false });
    expect(screen.queryByText('Question')).toBeNull();
    expect(screen.getByText('Read 1 file, used 1 tool')).toBeInTheDocument();
  });
});
