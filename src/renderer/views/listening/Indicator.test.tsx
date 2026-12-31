// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sign of an open microphone: what it says at each moment, and the click that closes it.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { ListeningNow, ListeningState } from '../../../common/ipc/listening-api';
import { partly } from '../../../../testing/stand-in';
import { Indicator } from './Indicator';

const OFF: ListeningState = { mode: 'off', isHearing: false, isReady: false, isSpeaking: false, isWriting: false, isCalled: false, isForStop: false, isAlwaysOn: false, level: 0, problem: null };
const nowOf = (state: Partial<ListeningState>): ListeningNow => ({ state: { ...OFF, ...state }, shortcut: { keys: '', isOn: false, problem: null }, hasEngine: true, toDownload: null, dictation: { hasButton: true, isLive: false } });

/** Until the page listens, or asks. */
const nobody: (now: ListeningNow) => void = () => {};
const api = { getListening: vi.fn<() => Promise<ListeningNow | null>>(), closeMicrophone: vi.fn(() => Promise.resolve()), tell: nobody };

beforeEach(() => {
  api.getListening.mockReset().mockResolvedValue(null);
  api.closeMicrophone.mockClear();
  window.api = partly<typeof window.api>({
    getListening: api.getListening,
    closeMicrophone: api.closeMicrophone,
    onListeningChanged: (listener: (now: ListeningNow) => void) => {
      api.tell = listener;
      return () => {};
    },
  });
});

/** Runs it, and lets the page answer. */
const afterwards = (run: () => void) =>
  act(async () => {
    run();
    await Promise.resolve();
  });
const show = async (state: Partial<ListeningState>) => {
  await afterwards(() => {
    api.tell(nowOf(state));
  });
};

test('it says what the microphone is open for, and what is happening', async () => {
  render(<Indicator />);
  expect(document.querySelector('button')).toBeNull();
  for (const [state, words] of [
    [{ mode: 'command' }, 'Opening the microphone…'],
    [{ mode: 'command', isHearing: true }, 'Say what to do'],
    [{ mode: 'command', isHearing: true, isSpeaking: true }, 'Listening…'],
    [{ mode: 'command', isWriting: true }, 'Loading the engine…'],
    [{ mode: 'command', isWriting: true, isReady: true }, 'Writing…'],
    [{ mode: 'dictation', isHearing: true }, 'Speak: your words are written'],
    [{ mode: 'test', isHearing: true }, 'Say something'],
    [{ mode: 'always', isHearing: true, isCalled: true }, 'Say what to do'],
    [{ mode: 'always', isForStop: true }, 'Opening the microphone…'],
    [{ mode: 'always', isForStop: true, isHearing: true, isSpeaking: true }, 'Say “stop” or “pause”'],
    [{ mode: 'always', isForStop: true, isHearing: true, problem: 'A sentence was lost.' }, 'A sentence was lost.'],
    [{ mode: 'always', problem: 'No microphone is connected.' }, 'No microphone is connected.'],
    [{ problem: 'Axiboard heard nothing.' }, 'Axiboard heard nothing.'],
  ] as const) {
    await show(state);
    expect(screen.getByRole('status').textContent).toBe(words);
  }
});

test('while it waits for its name it is only a sign, that says what it is to who asks', async () => {
  render(<Indicator />);
  await show({ mode: 'always', isHearing: true, isSpeaking: true });
  expect(screen.getByRole('status').textContent).toBe('');
  expect(screen.getByRole('button').title).toBe('Axiboard listens for its name. Click to turn always listening off.');
  await show({ mode: 'always', isForStop: true, isHearing: true });
  expect(screen.getByRole('button').title).toBe('Axiboard listens for a word that stops it. Click to turn always listening off.');
});

test('a click closes the microphone, and its mark moves with the voice', async () => {
  api.getListening.mockResolvedValue(nowOf({ mode: 'command', isHearing: true, level: 0.4 }));
  await afterwards(() => {
    render(<Indicator />);
  });
  const button = screen.getByRole('button');
  expect(button.style.getPropertyValue('--level')).toBe('0.4');
  expect([button.title, button.dataset.mode]).toEqual(['Click to close the microphone.', 'command']);
  fireEvent.click(button);
  expect(api.closeMicrophone).toHaveBeenCalledOnce();
});

test('with always listening on, a click on a command or a dictation says that it goes off too', async () => {
  render(<Indicator />);
  await show({ mode: 'dictation', isHearing: true, isAlwaysOn: true });
  const button = screen.getByRole('button');
  expect([button.title, button.getAttribute('aria-label')]).toEqual(Array(2).fill('Click to close the microphone and turn always listening off.'));
});

test('what it was told while it asked is newer than the answer', async () => {
  let answer: (now: ListeningNow | null) => void = () => {};
  api.getListening.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  render(<Indicator />);
  await show({ mode: 'command', isHearing: true });
  await afterwards(() => {
    answer(nowOf({}));
  });
  expect(screen.getByRole('status').textContent).toBe('Say what to do');
});
