// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first use of the microphone with no engine: what is downloaded, and what the user is told of it.
import { beforeEach, expect, test, vi } from 'vitest';
import { partly } from '../../../../testing/stand-in';
import { engine, fakeVoiceApi } from '../../../../testing/voice-api';
import { dictationNews } from './dictation-news';
import { bringFirstEngine } from './first-engine';

let voice: ReturnType<typeof fakeVoiceApi>;
beforeEach(() => {
  voice = fakeVoiceApi();
  window.api = partly<typeof window.api>(voice.api);
  Object.assign(voice.now, { hasEngine: false, toDownload: { id: 'tiny', name: 'TinyASR', bytes: 39_257_754 } });
  dictationNews.set(null);
});

test('the suggested one is downloaded, and the user is told when it comes and when it is here', async () => {
  const told: (string | undefined)[] = [];
  const stop = dictationNews.subscribe(() => {
    told.push(dictationNews.get()?.why);
  });
  voice.engines.engines = [engine('other'), engine('tiny', { state: 'ready' })];
  await bringFirstEngine();
  stop();
  expect(voice.api.downloadSpeechEngine).toHaveBeenCalledExactlyOnceWith('tiny');
  expect(told).toEqual(['TinyASR is being downloaded (39 MB): it writes what you say. Dictate once it is here.', 'TinyASR is here: you can dictate now.']);
  expect(voice.api.openDictation).not.toHaveBeenCalled();
});

test('a download that stops says why, and one that was cancelled says so', async () => {
  voice.api.downloadSpeechEngine.mockResolvedValueOnce({ error: 'No network' });
  await bringFirstEngine();
  expect(dictationNews.get()?.why).toBe('No network');
  voice.engines.engines = [engine('tiny')];
  await bringFirstEngine();
  expect(dictationNews.get()?.why).toBe('The download of TinyASR was cancelled.');
});

test('when one has to be chosen, it says where, and nothing is downloaded', async () => {
  voice.now.toDownload = null;
  await bringFirstEngine();
  voice.api.getListening.mockResolvedValueOnce(null);
  await bringFirstEngine();
  expect(dictationNews.get()?.why).toBe('Download an engine first, in Settings › Voice.');
  expect(voice.api.downloadSpeechEngine).not.toHaveBeenCalled();
});

test('while it comes the user is told once, however long it takes, and of an engine that is not in the list nothing is said', async () => {
  vi.useFakeTimers();
  let arrive = (): void => {};
  voice.api.downloadSpeechEngine.mockReturnValueOnce(
    new Promise((resolve) => {
      arrive = () => {
        resolve({ error: null });
      };
    }),
  );
  let told = 0;
  const stop = dictationNews.subscribe(() => {
    told += 1;
  });
  const done = bringFirstEngine();
  for (const engines of [[], [engine('tiny', { state: 'downloading', bytes: 7 })]]) {
    voice.engines.engines = engines;
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(told).toBe(1);
  voice.engines.engines = [engine('tiny', { state: 'ready' })];
  arrive();
  // The microphone knows of it a moment later.
  await vi.advanceTimersByTimeAsync(150);
  voice.now.hasEngine = true;
  await vi.advanceTimersByTimeAsync(100);
  await done;
  stop();
  expect([told, dictationNews.get()?.why]).toEqual([2, 'TinyASR is here: you can dictate now.']);
  vi.useRealTimers();
});
