// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The step of the voice: the engine a dictation takes, its download, the field to try it in, and what is in the way.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { engine } from '../../../../testing/voice-api';
import { alerts, foot, makeComputer, openSteps, press, row, settle, step, turn } from './onboarding.scenarios';

let computer: ReturnType<typeof makeComputer>;
beforeEach(() => {
  computer = makeComputer();
});
afterEach(cleanup);

async function openVoice(saved: Record<string, unknown> = {}): Promise<void> {
  await openSteps('all', saved);
  await step('voice').open();
}
const field = () => screen.queryByRole('textbox', { name: 'Try the dictation' });

test('the engine is downloaded with a click, and the steps go on meanwhile', async () => {
  await openVoice();
  expect(field()).toBeNull();
  expect(row('TinyASR').getByText('39 MB to download')).toBeTruthy();
  expect(row('TinyASR').getByText('Four languages only.')).toBeTruthy();
  await press('Download');
  expect(computer.api.downloadSpeechEngine).toHaveBeenCalledWith('tiny');
  await computer.engineIs({ state: 'downloading', bytes: 24_300_000 });
  expect(step('voice').says).toBe('Voice: Downloading, 62%');
  expect(screen.getByRole('progressbar', { name: 'Download of TinyASR' })).toBeTruthy();
  expect(foot()).toEqual(['Close setup', 'Back', 'Continue']);
  await press('Cancel');
  expect(computer.api.cancelSpeechDownload).toHaveBeenCalledWith('tiny');
  await computer.engineIs({ state: 'partial' });
  expect(row('TinyASR').getByRole('button', { name: 'Resume' })).toBeTruthy();
});

test('once it is here, the focus is in the field to try it in, with the microphone on it', async () => {
  await openVoice();
  await computer.engineIs({ state: 'ready' });
  expect(document.activeElement).toBe(field());
  expect(step('voice')).toMatchObject({ says: 'Voice: TinyASR', mark: 'done' });
  expect(row('TinyASR').queryByRole('button')).toBeNull();
});

test('a field that comes while the user is at another control leaves the focus there', async () => {
  await openVoice();
  screen.getByRole('switch', { name: 'Dictation button' }).focus();
  await computer.engineIs({ state: 'ready' });
  expect(field()).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Dictation button' }));
});

test('without the button there is no field to try it in, and the choice is saved', async () => {
  await openVoice();
  await computer.engineIs({ state: 'ready' });
  await turn('Dictation button');
  expect(computer.api.patchSetting).toHaveBeenCalledWith('global', { voiceDictationButton: false });
  expect(field()).toBeNull();
});

test('who has an engine finds it there, and downloads nothing', async () => {
  computer.voice.now.hasEngine = true;
  computer.voice.engines.engines = [engine('own', { name: 'Parakeet', state: 'ready', isUsed: true })];
  await openSteps();
  expect(step('voice').says).toBe('Voice: Ready');
  await step('voice').open();
  expect(step('voice').says).toBe('Voice: Parakeet');
  expect(document.activeElement).toBe(field());
});

test('a model that another app has is used from there', async () => {
  computer.voice.engines.engines = [engine('own', { name: 'Parakeet', note: 'A note.', isUsed: true, sharedBy: { app: 'FluidVoice', toDownload: 1_000_000 } })];
  await openVoice();
  expect(row('Parakeet').getByText(/in the folder of FluidVoice/)).toBeTruthy();
  expect(row('Parakeet').queryByText('A note.')).toBeNull();
  await press('Use');
  expect(computer.api.downloadSpeechEngine).toHaveBeenCalledWith('own');
});

test('why a download did not start, or stopped, is said until the next one', async () => {
  computer.api.downloadSpeechEngine.mockResolvedValueOnce({ error: 'Another one is on its way.' });
  await openVoice();
  await press('Download');
  expect(alerts()).toEqual(['Another one is on its way.']);
  await press('Download');
  expect(alerts()).toEqual([]);
  await computer.engineIs({ error: { code: 'offline', message: 'There is no connection.', needed: null, free: null } });
  expect(alerts()).toEqual(['There is no connection.']);
});

test('a microphone that the system does not give is said, and looked at again when the user comes back', async () => {
  computer.rows.set('microphone', { id: 'microphone', label: 'Microphone', state: 'fix', text: 'macOS does not let Axiboard use the microphone.' });
  await openVoice();
  await computer.engineIs({ state: 'ready' });
  expect(step('voice')).toMatchObject({ says: 'Voice: Microphone blocked', mark: 'open' });
  expect(alerts()).toEqual(['macOS does not let Axiboard use the microphone.']);
  expect(field()).toBeNull();
  computer.rows.set('microphone', { error: 'Only a page of Axiboard may ask this.' });
  act(() => {
    fireEvent.focus(window);
  });
  await settle();
  expect(alerts()).toEqual([]);
  expect(field()).toBeTruthy();
});

test('where there is no dictation it says why, and offers nothing', async () => {
  computer.voice.now.toDownload = null;
  Object.assign(computer.voice.engines, { unavailable: 'There is no dictation engine for Windows on Arm.', engines: [] });
  await openSteps();
  expect(step('voice').says).toBe('Voice: ');
  await step('voice').open();
  expect(step('voice').says).toBe('Voice: Not on this computer');
  expect(alerts()).toEqual(['There is no dictation engine for Windows on Arm.']);
  expect(screen.queryByRole('switch')).toBeNull();
});

test('it says that it is looking until the engines are known', async () => {
  computer.api.getSpeech.mockReturnValue(new Promise(() => {}));
  await openVoice();
  expect(screen.getByRole('status').textContent).toBe('Checking…');
});
