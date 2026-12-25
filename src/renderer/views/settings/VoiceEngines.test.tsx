// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes with the last speech engine is said before it is deleted; VoiceSection.test.tsx has the rest of the list.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { engine, fakeVoiceApi } from '../../../../testing/voice-api';
import { partly } from '../../../../testing/stand-in';
import { VoiceEngines } from './VoiceEngines';

const confirm = vi.fn(() => false);
let voice: ReturnType<typeof fakeVoiceApi>;

beforeEach(() => {
  voice = fakeVoiceApi();
  window.api = partly<typeof window.api>(voice.api);
  vi.spyOn(window, 'confirm').mockImplementation(confirm);
});
afterEach(() => { vi.restoreAllMocks(); });

const AGAIN = 'Delete Engine a from this computer?\n\nYou can download it again.';
test.each([
  ['the last one', 'missing', true, `${AGAIN} Without it there is no dictation, and Always listening turns off.`],
  ['the last one, with always listening off', 'missing', false, `${AGAIN} Without it there is no dictation.`],
  ['one that leaves its place to another', 'ready', true, AGAIN],
] as const)('%s', async (_which, other, isAlwaysListening, question) => {
  voice.engines.engines = [engine('a', { state: 'ready', isUsed: true }), engine('b', { state: other })];
  await act(async () => { render(<VoiceEngines isSeen use={() => {}} isAlwaysListening={isAlwaysListening} />); await Promise.resolve(); });
  fireEvent.click(within(screen.getByRole('group', { name: 'Engine a' })).getByRole('button', { name: 'Delete' }));
  expect(confirm).toHaveBeenLastCalledWith(question);
  expect(voice.api.deleteSpeechEngine).not.toHaveBeenCalled();
});
