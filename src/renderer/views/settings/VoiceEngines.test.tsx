// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes with the last speech engine is said before it is deleted, and one that another app has is used where it is;
// VoiceSection.test.tsx has the rest of the list.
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
afterEach(() => {
  vi.restoreAllMocks();
});

const AGAIN = 'Delete Engine a from this computer?\n\nYou can download it again.';
test.each([
  ['the last one', 'missing', true, `${AGAIN} Without it there is no dictation, and Always listening turns off.`],
  ['the last one, with always listening off', 'missing', false, `${AGAIN} Without it there is no dictation.`],
  ['one that leaves its place to another', 'ready', true, AGAIN],
] as const)('%s', async (_which, other, isAlwaysListening, question) => {
  voice.engines.engines = [engine('a', { state: 'ready', isUsed: true }), engine('b', { state: other })];
  await act(async () => {
    render(<VoiceEngines isSeen chosen="a" use={() => {}} isAlwaysListening={isAlwaysListening} />);
    await Promise.resolve();
  });
  fireEvent.click(within(screen.getByRole('group', { name: 'Engine a' })).getByRole('button', { name: 'Delete' }));
  expect(confirm).toHaveBeenLastCalledWith(question);
  expect(voice.api.deleteSpeechEngine).not.toHaveBeenCalled();
});

const show = (chosen = '') => <VoiceEngines isSeen chosen={chosen} use={() => {}} isAlwaysListening={false} />;
async function open() {
  let page: ReturnType<typeof render> | null = null;
  await act(async () => {
    page = render(show());
    await Promise.resolve();
  });
  return {
    choose: (id: string) =>
      act(async () => {
        page?.rerender(show(id));
        await Promise.resolve();
      }),
  };
}
const row = (name: string) => within(screen.getByRole('group', { name }));
const shared = (more: Parameters<typeof engine>[1] = {}, toDownload = 0) => engine('v3', { totalBytes: 461e6, files: [{ path: '/home/FluidAudio/v3', bytes: 461e6 }], sharedBy: { app: 'FluidVoice', toDownload }, ...more });

test('a model of another app says whose it is, and what is missing comes as it is used', async () => {
  voice.engines.engines = [shared({ note: 'It takes a minute.' }, 1.2e6)];
  voice.api.downloadSpeechEngine.mockResolvedValueOnce({ error: 'No network' });
  await open();
  expect(row('Engine v3').getByText('461 MB in the folder of FluidVoice. It is used from there, and nothing is copied. Only the voice detector is missing (1 MB): it comes when you press Use. It takes a minute.')).toBeInTheDocument();
  expect(row('Engine v3').queryByRole('button', { name: /Download|Delete/ })).toBeNull();
  await act(async () => {
    fireEvent.click(row('Engine v3').getByRole('button', { name: 'Use' }));
    await Promise.resolve();
  });
  expect(voice.api.downloadSpeechEngine).toHaveBeenCalledWith('v3');
  expect(row('Engine v3').getByRole('alert')).toHaveTextContent('No network');
});

test('while the voice detector comes for it, it can be cancelled, and once it is in use there is nothing to press', async () => {
  voice.engines.engines = [shared({ state: 'downloading' }, 1.2e6)];
  const page = await open();
  expect(row('Engine v3').getByText('Getting the voice detector, which every engine needs…')).toBeInTheDocument();
  expect(row('Engine v3').queryByRole('progressbar')).toBeNull();
  fireEvent.click(row('Engine v3').getByRole('button', { name: 'Cancel' }));
  expect(voice.api.cancelSpeechDownload).toHaveBeenCalledWith('v3');
  voice.engines.engines = [shared({ state: 'ready', isUsed: true })];
  await page.choose('v3');
  expect(row('Engine v3').getByText('461 MB in the folder of FluidVoice. It is used from there, and nothing is copied.')).toBeInTheDocument();
  expect(row('Engine v3').getByText('In use')).toBeInTheDocument();
  expect(
    row('Engine v3')
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual(['Apache-2.0', 'About the model', '']);
});

test('every file says how much it takes and where it is, and so do the voice detector and what macOS made ready', async () => {
  voice.engines.engines = [engine('a', { state: 'partial', files: [{ path: '/data/a.gguf.part', bytes: 30e6 }] }), engine('b')];
  voice.engines.detector = { path: '/data/detector.gguf', bytes: 1.2e6 };
  voice.engines.prepared = { path: '/caches/axiboard-speech', bytes: 73e6 };
  await open();
  expect(row('Engine a').getByRole('listitem')).toHaveTextContent('30 MB/data/a.gguf.part');
  expect(row('Engine b').queryByRole('listitem')).toBeNull();
  expect(row('Voice detector').getByRole('listitem')).toHaveTextContent('1 MB/data/detector.gguf');
  expect(row('Made ready by macOS').getByRole('listitem')).toHaveTextContent('73 MB/caches/axiboard-speech');
});

test('what to know of an engine is said before it is downloaded, and after', async () => {
  voice.engines.engines = [engine('tiny', { note: 'Four languages only.' }), engine('big', {})];
  await open();
  expect(row('Engine tiny').getByText('Four languages only.')).toBeInTheDocument();
  expect(row('Engine big').queryByText('Four languages only.')).toBeNull();
});
