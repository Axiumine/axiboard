// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A dictation as a page opens it: its sentences, those that are given back, and its end, each once.
import { beforeEach, expect, test, vi } from 'vitest';
import { fakeVoiceApi } from '../../../../testing/voice-api';
import { callsOf } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { openDictation } from './dictation';

let voice: ReturnType<typeof fakeVoiceApi>;
beforeEach(() => {
  voice = fakeVoiceApi();
  window.api = partly<typeof window.api>(voice.api);
});

function open(request = {}) {
  const handlers = { onText: vi.fn(), onKept: vi.fn(), onEnd: vi.fn(), onNoEngine: vi.fn() };
  return { ...handlers, dictation: openDictation(request, handlers) };
}
const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

test('it brings its own sentences, and lets go when it is over', async () => {
  const { dictation, onText, onKept, onEnd } = open({ sessionId: 's1' });
  await settled();
  expect(voice.api.openDictation).toHaveBeenCalledWith({ sessionId: 's1' });
  voice.heard.tell({ id: 7, type: 'text', text: 'of another' });
  voice.heard.tell({ id: 1, type: 'text', text: 'one' });
  voice.heard.tell({ id: 1, type: 'kept', text: 'two', why: 'It waits for you' });
  expect([callsOf(onText), callsOf(onKept)]).toEqual([[['one']], [['two', 'It waits for you']]]);
  dictation.finish();
  await settled();
  expect(voice.api.endDictation).toHaveBeenCalledWith(1);
  voice.heard.tell({ id: 1, type: 'end', problem: null });
  expect(onEnd).toHaveBeenCalledExactlyOnceWith(null);
  expect(voice.heard.count()).toBe(0);
});

test('what comes before its number is known is not lost', async () => {
  const { onText, onEnd } = open();
  voice.heard.tell({ id: 1, type: 'text', text: 'early' });
  voice.heard.tell({ id: 1, type: 'end', problem: 'No microphone' });
  expect(onText).not.toHaveBeenCalled();
  await settled();
  expect([callsOf(onText), callsOf(onEnd)]).toEqual([[['early']], [['No microphone']]]);
});

test('one that ends before it is open is ended as soon as it is', async () => {
  const { dictation } = open();
  dictation.finish();
  expect(voice.api.endDictation).not.toHaveBeenCalled();
  await settled();
  expect(voice.api.endDictation).toHaveBeenCalledWith(1);
});

test('one that has no engine says so in place of its end', async () => {
  voice.api.openDictation.mockResolvedValueOnce(null);
  const { dictation, onEnd, onNoEngine } = open();
  await settled();
  expect([callsOf(onNoEngine), callsOf(onEnd)]).toEqual([[[]], []]);
  dictation.finish();
  await settled();
  expect([voice.api.endDictation.mock.calls, voice.heard.count()]).toEqual([[], 0]);
});
