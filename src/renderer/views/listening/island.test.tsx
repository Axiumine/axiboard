// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// listening.html as it starts: it does what was wanted while it loaded, unless it was told something newer.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MicrophoneWanted } from '../../../common/ipc/listening-api';
import { partly } from '../../../../testing/stand-in';
import { installListening } from './island';

const read = vi.hoisted((): { samples: (samples: Float32Array) => void } => ({ samples: () => {} }));
vi.mock('./samples', () => ({
  readSamples: (_stream: unknown, onSamples: (samples: Float32Array) => void) => {
    read.samples = onSamples;
    return () => {};
  },
}));

/** Runs it, and lets the page answer. */
const afterwards = (run: () => void) =>
  act(async () => {
    run();
    await Promise.resolve();
  });
const media = Object.assign(new EventTarget(), {
  enumerateDevices: () => Promise.resolve([]),
  getUserMedia: vi.fn(() => Promise.resolve(partly<MediaStream>({ getTracks: () => [] }))),
});
const sent = { heard: vi.fn(), lost: vi.fn(), devices: vi.fn() };
/** Until the page listens, or asks. */
const nobody = () => {};
let tell: (wanted: MicrophoneWanted) => void = nobody;
let answer: (wanted: MicrophoneWanted | null) => void = nobody;

beforeEach(() => {
  vi.stubGlobal('navigator', { mediaDevices: media });
  media.getUserMedia.mockClear();
  document.body.innerHTML = '<div id="listening"></div>';
  window.api = partly<typeof window.api>({
    getListening: () => Promise.resolve(null),
    onListeningChanged: () => () => {},
    getMicrophoneWanted: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
    onMicrophoneWanted: (listener: (wanted: MicrophoneWanted) => void) => {
      tell = listener;
      return () => {};
    },
    sendMicrophoneHeard: sent.heard,
    sendMicrophoneLost: sent.lost,
    sendMicrophoneDevicesChanged: sent.devices,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test('it opens the microphone that was wanted while it loaded, and sends on what that gives', async () => {
  await afterwards(() => {
    installListening();
  });
  await afterwards(() => {
    answer({ isWanted: true, name: '' });
  });
  expect(media.getUserMedia).toHaveBeenCalledOnce();
  const samples = Float32Array.of(1);
  read.samples(samples);
  expect(sent.heard).toHaveBeenCalledWith(samples);
  media.dispatchEvent(new Event('devicechange'));
  expect(sent.devices).toHaveBeenCalledOnce();
  await afterwards(() => {
    tell({ isWanted: false, name: '' });
  });
  media.getUserMedia.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
  await afterwards(() => {
    tell({ isWanted: true, name: '' });
  });
  expect(sent.lost).toHaveBeenCalledWith('denied');
});

test('an answer older than what it was told is left alone, and so is none', async () => {
  await afterwards(() => {
    installListening();
  });
  await afterwards(() => {
    tell({ isWanted: false, name: '' });
  });
  await afterwards(() => {
    answer({ isWanted: true, name: '' });
  });
  expect(media.getUserMedia).not.toHaveBeenCalled();
  document.body.innerHTML = '';
  await afterwards(() => {
    installListening();
  });
  await afterwards(() => {
    answer(null);
  });
  expect(media.getUserMedia).not.toHaveBeenCalled();
});
