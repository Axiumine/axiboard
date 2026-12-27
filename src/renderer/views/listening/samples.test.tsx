// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// From a microphone's stream to pieces of 16 kHz audio, with the browser's audio made up.
import { afterEach, expect, test, vi } from 'vitest';
import { partly } from '../../../../testing/stand-in';
import { readSamples } from './samples';

afterEach(() => {
  vi.unstubAllGlobals();
});

const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** The audio of the browser: `give` is a frame that comes in. */
function setUp(tracks = ['track']) {
  const made = { rate: 0, sink: null as unknown, isClosed: false, isCancelled: false, closedFrames: 0, isConnected: false };
  let take: ((result: { value?: unknown; done: boolean }) => void) | null = null;
  const queue: { value?: unknown; done: boolean }[] = [];
  /** The microphone is taken away. */
  let fail: (why: Error) => void = () => {};
  const give = (result: { value?: unknown; done: boolean }) => {
    if (take) {
      take(result);
      take = null;
    } else queue.push(result);
  };
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor({ sampleRate, sinkId }: { sampleRate: number; sinkId: unknown }) {
        made.rate = sampleRate;
        made.sink = sinkId;
      }
      createMediaStreamSource() {
        return {
          connect: () => {
            made.isConnected = true;
          },
        };
      }
      close() {
        made.isClosed = true;
        return Promise.resolve();
      }
    },
  );
  vi.stubGlobal(
    'MediaStreamAudioDestinationNode',
    class {
      stream = { getAudioTracks: () => tracks };
    },
  );
  vi.stubGlobal(
    'MediaStreamTrackProcessor',
    class {
      readable = {
        getReader: () => ({
          read: () =>
            new Promise((resolve, reject) => {
              fail = reject;
              const next = queue.shift();
              if (next) resolve(next);
              else take = resolve;
            }),
          cancel: () => {
            made.isCancelled = true;
            give({ done: true });
            return Promise.resolve();
          },
        }),
      };
    },
  );
  const frame = (value: number, length: number) => ({
    done: false,
    value: {
      numberOfFrames: length,
      copyTo: (into: Float32Array, options: unknown) => {
        expect(options).toEqual({ planeIndex: 0, format: 'f32-planar' });
        into.fill(value);
      },
      close: () => {
        made.closedFrames += 1;
      },
    },
  });
  return {
    made,
    give,
    frame,
    fail: () => {
      fail(new Error('gone'));
    },
  };
}

test('small frames become pieces of a twentieth of a second, each an array of its own', async () => {
  const { made, give, frame } = setUp();
  const pieces: Float32Array[] = [];
  const stop = readSamples(partly<MediaStream>({}), (samples) => {
    pieces.push(samples);
  });
  expect(made).toMatchObject({ rate: 16_000, sink: { type: 'none' }, isConnected: true });
  for (let at = 0; at < 11; at += 1) {
    give(frame(at, 160));
    await settled();
  }
  expect(pieces.map((piece) => piece.length)).toEqual([800, 800]);
  expect([pieces[0]?.[0], pieces[0]?.[799], pieces[1]?.[0]]).toEqual([0, 4, 5]);
  expect(made.closedFrames).toBe(11);
  stop();
  await settled();
  expect([made.isCancelled, made.isClosed, pieces.length]).toEqual([true, true, 2]);
});

test('nothing comes after the stop, even a frame that was on its way', async () => {
  const { give, frame } = setUp();
  const pieces: Float32Array[] = [];
  const stop = readSamples(partly<MediaStream>({}), (samples) => {
    pieces.push(samples);
  });
  await settled();
  give(frame(1, 1600));
  stop();
  await settled();
  expect(pieces).toEqual([]);
});

test('a stream without audio is said to have none', () => {
  setUp([]);
  expect(() => readSamples(partly<MediaStream>({}), () => {})).toThrow('The stream has no audio.');
});

test("a microphone that is taken away ends the reading, and the browser's audio is still let go of", async () => {
  const { made, fail } = setUp();
  const stop = readSamples(partly<MediaStream>({}), () => {});
  await settled();
  fail();
  await settled();
  stop();
  await settled();
  expect([made.isCancelled, made.isClosed]).toEqual([true, true]);
});
