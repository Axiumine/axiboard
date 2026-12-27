// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { pressText, textsOf } from '@/activity/testing/press';
import { chatRegExp, findInRows } from '@/chat/chat-find';
import { groupTools } from '@axiboard/shared/chat/chat-groups';
import { ChatView } from '../ChatView';

let mockValues: { questionCards?: boolean } | undefined;
// The test renderer has host views only: the button's style is on a component above its text.
type Fiber = { memoizedProps?: { style?: unknown }; return: Fiber } | null;

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/settings/queries', () => ({ useGlobalSettings: () => ({ data: mockValues && { values: mockValues } }) }));
jest.mock('@/projects/queries', () => ({ useMinute: () => 0 }));
// The picture viewer and the tabs' swipe need reanimated's native part, which a test does not have.
jest.mock('@/components/chat/ImageViewer', () => ({ ImageViewer: () => null, openImageViewer: () => {} }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/project/SwipeTabs', () => ({}));

const QUESTIONS = [
  { header: 'Store', question: 'Which database?', options: [{ label: 'SQLite', description: 'One file' }, { label: 'Postgres' }] },
  { question: 'Which checks?', multiSelect: true, options: [{ label: 'Lint' }, { label: 'Tests' }] },
];

const ask = (rest: { result?: string; error?: boolean } = {}): ChatItem => ({ kind: 'tool', id: 't1', name: 'AskUserQuestion', summary: '', input: { questions: QUESTIONS }, ...rest });
const ANSWERED = 'User has answered your questions: "Which database?"="SQLite", "Which checks?"="Lint, Docs". You can now continue.';

const mounted: ReturnType<typeof createRoot>[] = [];
async function show(items: ChatItem[], onOpenTerminal?: () => void, state: 'attention' | 'running' | 'idle' = 'attention') {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(<ChatView items={items} error="" state={state} onOpenTerminal={onOpenTerminal} />);
  });
  return renderer;
}

beforeEach(() => {
  mockValues = {};
});
afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
});

describe('a question of the agent in the chat', () => {
  it('shows as a card that leads to the terminal while it waits', async () => {
    const open = jest.fn();
    const renderer = await show([ask()], open);
    expect(textsOf(renderer)).toEqual(expect.arrayContaining(['Questions', 'Waiting for your answer', 'Store', 'Which database?', 'SQLite', 'One file', 'More than one can be chosen']));
    expect(await pressText(renderer, 'Answer in terminal')).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('waits although the session no longer says it needs attention, whatever call follows', async () => {
    const after: ChatItem = { kind: 'tool', id: 't2', name: 'Bash', summary: 'ls', input: {} };
    const all = textsOf(await show([ask(), after], () => {}, 'running'));
    expect(all).toContain('Waiting for your answer');
    expect(all).toContain('Answer in terminal');
  });

  it('reads each option as one element, chosen or not, and the button answers to the press', async () => {
    const renderer = await show([ask({ result: ANSWERED })]);
    const options = renderer.container.queryAll((node) => node.props.accessibilityState !== undefined && node.props.accessible === true);
    expect(options.map((node) => node.props.accessibilityState.selected)).toEqual([true, false, true, false]);
    const waiting = await show([ask()], () => {});
    const [label] = waiting.container.queryAll((node) => node.type === 'Text' && node.children.join('') === 'Answer in terminal');
    let at = label.unstable_fiber as Fiber;
    while (at && typeof at.memoizedProps?.style !== 'function') at = at.return;
    const style = at?.memoizedProps?.style as (state: { pressed: boolean }) => unknown;
    expect(style({ pressed: true })).not.toEqual(style({ pressed: false }));
  });

  it('has no way to the terminal where the terminal is already in view', async () => {
    const all = textsOf(await show([ask()]));
    expect(all).toContain('Waiting for your answer');
    expect(all).not.toContain('Answer in terminal');
  });

  it('shows the choice and what was written once answered', async () => {
    const renderer = await show([ask({ result: ANSWERED })], () => {});
    const all = textsOf(renderer);
    expect(all).toContain('Answered');
    expect(all.filter((text) => text === 'Chosen')).toHaveLength(2);
    expect(all.join('\n')).toContain('Your answer: ');
    expect(all).not.toContain('Answer in terminal');
  });

  it('says it was cancelled', async () => {
    expect(textsOf(await show([ask({ result: 'rejected', error: true })]))).toContain('Cancelled');
  });

  it('says it got no answer, and nothing once the session does not run', async () => {
    expect(textsOf(await show([ask({ result: 'The user did not say.' })]))).toContain('Not answered');
    const one: ChatItem = { kind: 'tool', id: 't0', name: 'AskUserQuestion', summary: '', input: { questions: [QUESTIONS[0]] } };
    const all = textsOf(await show([one], () => {}, 'idle'));
    expect(all).toContain('Question');
    expect(all).not.toContain('Waiting for your answer');
    expect(all).not.toContain('Answer in terminal');
  });

  it('shows with a computer whose settings are not there', async () => {
    mockValues = undefined;
    expect(textsOf(await show([ask()]))).toContain('Which database?');
  });

  it('is a tool row when the computer turned the cards off', async () => {
    mockValues = { questionCards: false };
    const all = textsOf(await show([ask()], () => {}));
    expect(all).toContain('AskUserQuestion');
    expect(all).not.toContain('Which database?');
    expect(all).not.toContain('Answer in terminal');
  });
});

describe('the find in a question', () => {
  const rows = groupTools([ask({ result: ANSWERED })]);
  const keys = (query: string, cards?: boolean) => findInRows(rows, chatRegExp(query, { matchCase: false, wholeWord: false, isRegex: false }), undefined, cards).matches.map((m) => [m.key, m.folds]);

  it('matches what the card shows, with nothing to open', () => {
    expect(keys('sqlite')).toEqual([['t1:q0:option0', []]]);
    expect(keys('file')).toEqual([['t1:q0:description0', []]]);
    expect(keys('docs')).toEqual([['t1:q1:written', []]]);
  });

  it("matches the tool row's texts without the cards", () => {
    expect(keys('askuser', false)).toEqual([['t1:name', []]]);
    expect(keys('askuser')).toEqual([]);
  });
});
