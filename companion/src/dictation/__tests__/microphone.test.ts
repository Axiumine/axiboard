// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import { MicrophoneRefused } from '../model';

type Listener = (event: any) => void;

/** The native stream of expo-audio, as its documentation has it. */
let mockGranted = true;
let mockRate = 16_000;
let mockFails = false;
let mockStreams: { options: unknown; listeners: Map<string, Listener>; done: string[] }[] = [];
jest.mock('expo-audio', () => ({
  requestRecordingPermissionsAsync: async () => ({ granted: mockGranted }),
  AudioModule: {
    AudioStream: function AudioStream(options: unknown) {
      const listeners = new Map();
      const stream = {
        options,
        listeners,
        done: [] as string[],
        sampleRate: 0,
        addListener: (name: string, listener: unknown) => {
          listeners.set(name, listener);
          return { remove: () => listeners.delete(name) };
        },
        start: async () => {
          if (mockFails) throw new Error('The microphone is held by another app');
          stream.sampleRate = mockRate;
        },
        stop: () => {
          stream.done.push('stop');
          listeners.get('audioStreamStatus')?.({ isStreaming: false });
        },
        release: () => {
          stream.done.push('release');
        },
      };
      mockStreams.push(stream);
      return stream;
    },
  },
}));
const mockOpenSettings = jest.fn(async () => {});
let mockFocus: ((focused: boolean) => void) | null = null;
let mockIsFocused = true;
const mockBack = jest.fn<() => Promise<boolean>>();
jest.mock('../in-front', () => ({ ...jest.requireActual<typeof import('../in-front')>('../in-front'), backInFront: () => mockBack() }));
jest.mock('@/shell/shell', () => ({
  needShell: () => ({
    openMicrophoneSettings: mockOpenSettings,
    focused: () => mockIsFocused,
    onFocus: (listener: (focused: boolean) => void) => {
      mockFocus = listener;
      return () => {
        mockFocus = null;
      };
    },
  }),
}));

// By their files: an import of either would be taken for the web's by the linter.
const phone = jest.requireActual<typeof import('../microphone')>('../microphone.ts');
const computer = jest.requireActual<typeof import('../microphone.web')>('../microphone.web.ts');

const heard: number[] = [];
const ended = jest.fn();
const listener = {
  onSound: (sound: Int16Array) => {
    heard.push(...sound);
  },
  onEnded: ended,
};

beforeEach(() => {
  mockGranted = true;
  mockRate = 16_000;
  mockFails = false;
  mockStreams = [];
  heard.length = 0;
  ended.mockClear();
});

describe('the microphone of a phone', () => {
  it('is asked for, and a no is told apart', async () => {
    await phone.askForMicrophone();
    mockGranted = false;
    await expect(phone.askForMicrophone()).rejects.toBeInstanceOf(MicrophoneRefused);
  });

  it('gives its sound as it comes, and closed by the app it does not say that it ended', async () => {
    const close = await phone.openMicrophone(listener);
    const [stream] = mockStreams;
    expect(stream!.options).toEqual({ sampleRate: 16_000, channels: 1, encoding: 'int16' });
    stream!.listeners.get('audioStreamStatus')!({ isStreaming: true });
    stream!.listeners.get('audioStreamBuffer')!({ data: Int16Array.of(1, -2).buffer });
    expect(heard).toEqual([1, -2]);
    close();
    expect(stream!.done).toEqual(['stop', 'release']);
    expect(ended).not.toHaveBeenCalled();
  });

  it('says that it ended when the system takes it', async () => {
    await phone.openMicrophone(listener);
    mockStreams[0]!.listeners.get('audioStreamStatus')!({ isStreaming: false });
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('is let go when it does not open, or gives another sound', async () => {
    mockFails = true;
    await expect(phone.openMicrophone(listener)).rejects.toThrow('held by another app');
    mockFails = false;
    mockRate = 48_000;
    await expect(phone.openMicrophone(listener)).rejects.toThrow('does not give the sound');
    expect(mockStreams.map(({ done }) => done)).toEqual([
      ['stop', 'release'],
      ['stop', 'release'],
    ]);
  });
});

describe('the microphone of Axiboard Remote', () => {
  const track = { stop: jest.fn(), onended: null as (() => void) | null };
  const context = { close: jest.fn(async () => {}), audioWorklet: { addModule: jest.fn(async (_file: string) => {}) }, createMediaStreamSource: jest.fn(() => ({ connect: jest.fn() })) };
  let port: { onmessage: Listener | null };
  let refusal: string | null;

  beforeEach(() => {
    jest.clearAllMocks();
    refusal = null;
    mockIsFocused = true;
    port = { onmessage: null };
    const getUserMedia = async () => {
      if (refusal) throw Object.assign(new Error('no'), { name: refusal });
      return { getTracks: () => [track] };
    };
    Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia } }, configurable: true });
    Object.assign(globalThis, { AudioContext: jest.fn(() => context), AudioWorkletNode: jest.fn(() => ({ port })) });
  });

  it('gives its sound at the rate the computer needs, and closes', async () => {
    await computer.askForMicrophone();
    const close = await computer.openMicrophone(listener);
    expect(globalThis.AudioContext).toHaveBeenCalledWith({ sampleRate: 16_000 });
    port.onmessage!({ data: Int16Array.of(5) });
    expect(heard).toEqual([5]);
    track.onended!();
    expect(ended).toHaveBeenCalledTimes(1);
    close();
    expect(track.onended).toBeNull();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it('ends when the window is no longer in front: a page does not know that it is out of sight', async () => {
    const close = await computer.openMicrophone(listener);
    mockFocus!(true);
    expect(ended).not.toHaveBeenCalled();
    mockFocus!(false);
    expect(ended).toHaveBeenCalledTimes(1);
    close();
    expect(mockFocus).toBeNull();
  });

  it('is not left open behind another app while the user is there: it opens again once they are back', async () => {
    mockIsFocused = false;
    mockBack.mockImplementationOnce(async () => {
      expect(track.stop).toHaveBeenCalledTimes(1);
      mockIsFocused = true;
      return true;
    });
    const close = await computer.openMicrophone(listener);
    expect(track.stop).toHaveBeenCalledTimes(1);
    close();
    expect(track.stop).toHaveBeenCalledTimes(2);
  });

  it('stays closed when they do not come back, or leave again as it opens', async () => {
    mockIsFocused = false;
    mockBack.mockResolvedValueOnce(false);
    await expect(computer.openMicrophone(listener)).rejects.toThrow(/in front/);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(globalThis.AudioContext).not.toHaveBeenCalled();
    mockBack.mockResolvedValueOnce(true);
    await expect(computer.openMicrophone(listener)).rejects.toThrow(/in front/);
    expect(track.stop).toHaveBeenCalledTimes(3);
    expect(mockFocus).toBeNull();
  });

  it('tells a no from a microphone that is not there or is taken', async () => {
    refusal = 'NotAllowedError';
    await expect(computer.openMicrophone(listener)).rejects.toBeInstanceOf(MicrophoneRefused);
    refusal = 'NotFoundError';
    await expect(computer.openMicrophone(listener)).rejects.toThrow('No microphone was found.');
    refusal = 'NotReadableError';
    await expect(computer.openMicrophone(listener)).rejects.toThrow('another app may be using it');
  });

  it('is let go when its sound cannot be read', async () => {
    context.audioWorklet.addModule.mockRejectedValueOnce(new Error('not found'));
    await expect(computer.openMicrophone(listener)).rejects.toThrow('not found');
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(context.close).toHaveBeenCalledTimes(1);
  });

  it("has the way to the system's settings", async () => {
    await computer.openMicrophoneSettings();
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
  });
});

it('the program beside the page hands over a tenth of a second at a time, in 16 bits', () => {
  const given: Int16Array[] = [];
  let Microphone: any;
  class AudioWorkletProcessor {
    port = { postMessage: (sound: Int16Array) => given.push(sound) };
  }
  const file = path.join(__dirname, '../../../public/microphone-worklet.js');
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    AudioWorkletProcessor,
    registerProcessor: (name: string, made: unknown) => {
      expect(name).toBe('microphone');
      Microphone = made;
    },
  });
  const microphone = new Microphone();
  expect(microphone.process([[]])).toBe(true);
  for (let i = 0; i < 25; i++) microphone.process([[Float32Array.from({ length: 128 }, (_, at) => [0, 0.5, -1, 2][at % 4]!)]]);
  expect(given.map(({ length }) => length)).toEqual([1600, 1600]);
  expect([...given[1]!.slice(0, 4)]).toEqual([0, 16383, -32767, 32767]);
});
