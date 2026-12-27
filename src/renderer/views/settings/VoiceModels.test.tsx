// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Commands: the models, a download, the try, and what is said when Ollama is not there.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { LocalModelState, ShownModel } from '../../../common/ipc/local-model-api';
import { stubView } from '../../../../testing/in-view';
import { partly } from '../../../../testing/stand-in';
import { fakeVoiceApi } from '../../../../testing/voice-api';
import { FieldState } from './field-state';
import { VoiceSection } from './VoiceSection';

let voice: ReturnType<typeof fakeVoiceApi>;
const model = (name: string, more: Partial<ShownModel> = {}): ShownModel => ({ name, bytes: 4e9, isInstalled: true, about: '', files: [], ...more });

beforeEach(() => {
  voice = fakeVoiceApi();
  stubView();
  window.api = partly<typeof window.api>(voice.api);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const afterwards = (run: () => void = () => {}) =>
  act(async () => {
    run();
    for (let wait = 0; wait < 5; wait++) await Promise.resolve();
  });
async function open(state: Partial<LocalModelState>, voiceModel = 'quick:4b') {
  Object.assign(voice.models, { chosen: voiceModel, ...state });
  render(<VoiceSection settings={{ voiceModel }} fields={new FieldState()} />);
  await afterwards();
}
const row = (name: string) => within(screen.getByRole('group', { name }));
const press = (name: string, within = screen as Pick<typeof screen, 'getByRole'>) =>
  afterwards(() => {
    fireEvent.click(within.getByRole('button', { name }));
  });
const saved = () => voice.api.patchSetting.mock.calls.map(([, patch]) => patch);

test('the models say how large they are, which one is in use, and one of them can be used in its place, or none', async () => {
  await open({
    models: [
      model('quick:4b', { about: 'Quick.' }),
      model('large:9b', { bytes: 8e9, isInstalled: false }),
      model('own:7b', {
        bytes: 740e6,
        files: [
          { path: '/models/blobs/sha256-a', bytes: 739e6 },
          { path: '/models/blobs/sha256-b', bytes: 1e6 },
        ],
      }),
    ],
  });
  expect(
    row('own:7b')
      .getAllByRole('listitem')
      .map((file) => file.textContent),
  ).toEqual(['739 MB/models/blobs/sha256-a', '1 MB/models/blobs/sha256-b']);
  expect(row('quick:4b').queryByRole('listitem')).toBeNull();
  expect(row('quick:4b').getByText('In use')).toBeInTheDocument();
  expect(row('quick:4b').getByText('Quick.')).toBeInTheDocument();
  expect(row('quick:4b').getByText('4 GB on this disk')).toBeInTheDocument();
  expect(row('large:9b').getByText('About 8 GB to download')).toBeInTheDocument();
  expect(row('large:9b').queryByRole('button', { name: 'Use' })).toBeNull();
  await press('Use', row('own:7b'));
  expect(voice.api.getLocalModel).toHaveBeenCalledTimes(2);
  await press('Use none', row('own:7b'));
  expect(saved()).toEqual([{ voiceModel: 'own:7b' }, { voiceModel: '' }]);
  expect(screen.queryByRole('button', { name: 'Try the model' })).toBeNull();
});

test('a download shows how far it is, holds the others, and can be cancelled', async () => {
  const models = [model('quick:4b', { isInstalled: false }), model('large:9b', { isInstalled: false })];
  await open({ models, problem: 'The model is not on this computer.' });
  expect(screen.getByRole('alert')).toHaveTextContent('The model is not on this computer.');
  expect(row('quick:4b').queryByText('In use')).toBeNull();
  await press('Download', row('quick:4b'));
  expect(voice.api.downloadLocalModel).toHaveBeenCalledWith('quick:4b');
  const now = { ...voice.models, problem: null };
  await afterwards(() => {
    voice.model.tell({ ...now, download: { name: 'quick:4b', done: 0, total: 0 } });
  });
  expect(row('quick:4b').getByText('Starting…')).toBeInTheDocument();
  expect(row('quick:4b').getByRole('progressbar')).not.toHaveAttribute('value');
  await afterwards(() => {
    voice.model.tell({ ...now, download: { name: 'quick:4b', done: 1e9, total: 4e9 } });
  });
  expect(row('quick:4b').getByText('1 GB of 4 GB')).toBeInTheDocument();
  expect(row('quick:4b').getByRole('progressbar')).toHaveAttribute('value', '1000000000');
  expect(row('large:9b').getByRole('button', { name: 'Download' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Try the model' })).toBeNull();
  await press('Cancel', row('quick:4b'));
  expect(voice.api.cancelLocalModelDownload).toHaveBeenCalledOnce();
});

test('the try says what was understood and how long it took, or what went wrong', async () => {
  await open({ models: [model('quick:4b')] });
  let answer: (nothing: null) => void = () => {};
  voice.api.tryLocalModel.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  await press('Try the model');
  expect(screen.getByText(/The first time it takes longer/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Try the model' })).toBeDisabled();
  await afterwards(() => {
    answer(null);
  });
  expect(screen.queryByText(/It understood/)).toBeNull();
  await press('Try the model');
  expect(screen.getByText('It understood “Open the settings” in 0.8 seconds. Nothing was done.')).toBeInTheDocument();
  voice.api.tryLocalModel.mockResolvedValueOnce({ ok: false, said: 'Open the settings', error: 'The model took too long, and was stopped.' });
  await press('Try the model');
  expect(screen.getByRole('alert')).toHaveTextContent('The model took too long, and was stopped.');
});

test('without Ollama it says what still works, where to get it, and looks again when asked', async () => {
  await open({ isRunning: false, models: [model('quick:4b', { isInstalled: false })] });
  expect(screen.getByRole('alert')).toHaveTextContent('Dictation and the commands said word by word work without it');
  expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
  await press('Get Ollama');
  expect(voice.api.openExternal).toHaveBeenCalledWith('https://ollama.com/download');
  voice.models.isRunning = true;
  await press('Look again');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('models that change outside Axiboard are read again when the user comes back to the window', async () => {
  await open({ models: [model('quick:4b')] });
  voice.models.models = [model('added:2b')];
  await afterwards(() => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(screen.getByRole('group', { name: 'added:2b' })).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'quick:4b' })).toBeNull();
});

test('an answer that comes after some news is old, and a page that may not read them shows none', async () => {
  let answer: (state: LocalModelState) => void = () => {};
  voice.api.getLocalModel.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  await open({});
  await afterwards(() => {
    voice.model.tell({ ...voice.models, models: [model('new:1b')] });
  });
  await afterwards(() => {
    answer({ ...voice.models, models: [model('old:1b')] });
  });
  expect(screen.queryByRole('group', { name: 'old:1b' })).toBeNull();
  expect(screen.getByRole('group', { name: 'new:1b' })).toBeInTheDocument();
});

test('a page that may not read them shows none', async () => {
  voice.api.getLocalModel.mockResolvedValue(null);
  await open({ isRunning: false });
  expect(screen.queryByRole('alert')).toBeNull();
});
