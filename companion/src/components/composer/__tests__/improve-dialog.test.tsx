// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, useEffect, useState } from 'react';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, later, press, shows, tap, type, valueOf } from '@/agents/testing/knowledge-actions';
import { DEFAULT_SETTINGS } from '@axiboard/shared/prompt-improver-model';
import { useImproveButton } from '../ImproveButton';

// The improver's button and its dialog: the prompt to correct, the context, the rewrite beside the original, and once more.

const mockCopy = jest.fn<(text: string) => Promise<boolean>>(async () => true);
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
let mockWindows = false;
const mockOffer = jest.fn<(id: string) => void>();
const mockOpenWindow = jest.fn<(spec: unknown, name?: string) => boolean>(() => true);
jest.mock('@/windows/draft-link', () => ({ offerDraft: (id: string) => mockOffer(id) }));
jest.mock('@/windows/open', () => ({ useCanOpenWindows: () => mockWindows, openWindow: (spec: unknown, name?: string) => mockOpenWindow(spec, name) }));
jest.mock('@/sessions/titles', () => ({ titleOf: () => 'Fix the cart' }));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));

/** The composer's field: what it holds, and typing in it. */
const field = { text: '', set: (_text: string): void => {} };

function Composer({ runtime }: { runtime?: string }) {
  const [text, setText] = useState('fix teh cart');
  useEffect(() => {
    Object.assign(field, { text, set: setText });
  }, [text]);
  return useImproveButton({ sessionId: 's1', session: { type: undefined, runtime }, text, getText: () => field.text, setText });
}

const runs = () => asked('improve-prompt');
const settings = (over: object = {}) => {
  desktop.answers['get-prompt-improver-settings'] = () => ({ settings: { ...DEFAULT_SETTINGS, ...over } });
};

beforeEach(() => {
  newDesktop();
  mockCopy.mockClear();
  for (const method of ['improve-prompt', 'get-prompt-improver-settings']) desktop.methods.add(method);
  settings();
  Object.assign(desktop.answers, { 'improve-prompt': () => ({ ok: true, text: 'Fix the cart.', engine: 'claude', ms: 3210 }), 'cancel-prompt-improvement': () => null });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('Improve prompt', () => {
  it('rewrites the prompt as it was corrected, in the context that was chosen, and puts the corrected rewrite in the field', async () => {
    const screen = await show(<Composer />);
    await tap(screen, 'Improve the prompt');
    expect(runs()).toEqual([]);
    expect([valueOf(screen, 'Prompt'), shows(screen, 'Prompt for Claude Code'), shows(screen, 'Claude Code on the computer rewrites it with your subscription, out of sight.')]).toEqual(['fix teh cart', true, true]);
    await type(screen, 'Prompt', 'fix the cart');
    await tap(screen, 'Prompt only');
    await tap(screen, 'Improve');
    expect(runs()).toEqual([['s1', 'fix the cart', { mode: 'none', runtime: 'claude' }]]);
    expect([shows(screen, 'Improved prompt · Claude Code · 3.2 s'), shows(screen, 'fix the cart')]).toEqual([true, false]);
    await tap(screen, 'Original prompt');
    expect(shows(screen, 'fix the cart')).toBe(true);
    await tap(screen, 'Hide the original prompt');
    await type(screen, 'Improved prompt', 'Fix the cart total.');
    await tap(screen, 'Replace');
    expect([field.text, shows(screen, 'sheet: Improve prompt')]).toEqual(['Fix the cart total.', false]);
    // The button takes it back, to what was in the field.
    await tap(screen, 'Undo the improved prompt');
    expect(field.text).toBe('fix teh cart');
  });

  it('asks once more from the same prompt, copies, and changes nothing when it is closed', async () => {
    const screen = await show(<Composer runtime="codex" />);
    await tap(screen, 'Improve the prompt');
    await tap(screen, 'Improve');
    await tap(screen, 'Copy');
    expect([mockCopy.mock.calls, shows(screen, 'Copied')]).toEqual([[['Fix the cart.']], true]);
    desktop.answers['improve-prompt'] = () => ({ ok: true, text: 'Second try.' });
    await tap(screen, 'Try again');
    expect(runs()).toEqual(Array(2).fill(['s1', 'fix teh cart', { mode: 'recent', runtime: 'codex' }]));
    expect([valueOf(screen, 'Improved prompt'), shows(screen, 'Improved prompt · Codex · 0.0 s'), shows(screen, 'Copied')]).toEqual(['Second try.', true, false]);
    mockCopy.mockRejectedValueOnce(new Error('No clipboard.'));
    await tap(screen, 'Copy');
    expect(shows(screen, 'Copied')).toBe(false);
    await tap(screen, 'Close sheet');
    expect(field.text).toBe('fix teh cart');
  });

  it('says what went wrong and keeps the prompt, and says nothing of a run that was stopped', async () => {
    const screen = await show(<Composer />);
    await tap(screen, 'Improve the prompt');
    for (const [answer, words] of [
      [() => ({ ok: false, error: 'Not signed in.' }), 'Not signed in.'],
      [() => ({ ok: false }), 'The prompt could not be improved.'],
      [() => Promise.reject(new Error('The computer took too long.')), 'The computer took too long.'],
      [() => Promise.reject('gone'), 'gone'],
    ] as const) {
      desktop.answers['improve-prompt'] = answer;
      await tap(screen, 'Improve');
      expect(shows(screen, words)).toBe(true);
    }
    const wait = later();
    desktop.answers['improve-prompt'] = () => wait.promise;
    await tap(screen, 'Improve');
    expect([shows(screen, 'Improving…'), await press(screen, 'Improving…')]).toEqual([true, false]);
    await tap(screen, 'Prompt only');
    await tap(screen, 'Stop');
    expect(asked('cancel-prompt-improvement')).toEqual([['s1']]);
    await wait.give({ ok: false, cancelled: true, error: 'Stopped.' });
    expect([shows(screen, 'Stopped.'), valueOf(screen, 'Prompt')]).toEqual([false, 'fix teh cart']);
    await type(screen, 'Prompt', 'x'.repeat(40_000));
    const before = runs().length;
    await tap(screen, 'Improve');
    expect([shows(screen, 'The prompt is longer than 32768 characters.'), runs().length]).toEqual([true, before]);
  });

  it('stops the run when it is closed', async () => {
    const wait = later();
    desktop.answers['improve-prompt'] = () => wait.promise;
    const screen = await show(<Composer />);
    await tap(screen, 'Improve the prompt');
    await tap(screen, 'Improve');
    await tap(screen, 'Close sheet');
    expect(asked('cancel-prompt-improvement')).toEqual([['s1']]);
    await wait.give({ ok: true, text: 'Too late.' });
    expect(field.text).toBe('fix teh cart');
  });

  it('with the question off, rewrites at once, and a long press opens the dialog', async () => {
    settings({ confirm: false });
    const said = alerts();
    const screen = await show(<Composer />);
    await tap(screen, 'Improve the prompt');
    expect([field.text, said.titles()]).toEqual(['Fix the cart.', []]);
    await act(async () => field.set('another thing'));
    await settle();
    const button = screen.container.queryAll((node) => node.props.accessibilityLabel === 'Improve the prompt')[0]!;
    let at = button.unstable_fiber as { memoizedProps?: { onLongPress?: () => void }; return: unknown } | null;
    while (at && !at.memoizedProps?.onLongPress) at = at.return as typeof at;
    await act(async () => at!.memoizedProps!.onLongPress!());
    expect(valueOf(screen, 'Prompt')).toBe('another thing');
  });
});
