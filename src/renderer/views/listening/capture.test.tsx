// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's microphone in the page that has it: which one opens, what happens when it is unplugged, and why it does not open.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { partly } from '../../../../testing/stand-in';
import { Capture } from './capture';

class FakeTrack extends EventTarget {
  isStopped = false;
  stop() {
    this.isStopped = true;
  }
}

/** The microphones that are connected, by their names, and what the page asked of them. */
function setUp(names = ['Built-in', 'USB']) {
  const devices = { names, refusal: null as string | null };
  const asked: (string | undefined)[] = [];
  const tracks: FakeTrack[] = [];
  const media = Object.assign(new EventTarget(), {
    enumerateDevices: () => Promise.resolve([partly<MediaDeviceInfo>({ kind: 'videoinput', label: 'USB', deviceId: 'camera' }), ...devices.names.map((label) => partly<MediaDeviceInfo>({ kind: 'audioinput', label, deviceId: `id of ${label}` }))]),
    getUserMedia: vi.fn(({ audio }: { audio: { deviceId?: { exact: string } } }) => {
      asked.push(audio.deviceId?.exact);
      if (devices.refusal) return Promise.reject(new DOMException('no', devices.refusal));
      const track = new FakeTrack();
      tracks.push(track);
      return Promise.resolve(partly<MediaStream>({ getTracks: () => [partly<MediaStreamTrack>(track)] }));
    }),
  });
  const reading: { count: number; why: Error | null; onSamples: (samples: Float32Array) => void } = { count: 0, why: null, onSamples: () => {} };
  const heard: Float32Array[] = [];
  const lost: string[] = [];
  let changes = 0;
  const capture = new Capture({
    media: partly<MediaDevices>(media),
    read: (_stream, onSamples) => {
      if (reading.why) throw reading.why;
      reading.count += 1;
      reading.onSamples = onSamples;
      return () => {
        reading.count -= 1;
      };
    },
    onSamples: (samples) => {
      heard.push(samples);
    },
    onLost: (why) => {
      lost.push(why);
    },
    onDevicesChanged: () => {
      changes += 1;
    },
  });
  return {
    capture,
    devices,
    media,
    asked,
    tracks,
    reading,
    heard,
    lost,
    changes: () => changes,
    plug: () => {
      media.dispatchEvent(new Event('devicechange'));
    },
  };
}

const settled = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
const open = (name = '') => ({ isWanted: true, name });
const CLOSED = { isWanted: false, name: '' };

describe('the microphone', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('opens when it is wanted, gives its audio, and is let go when it is not', async () => {
    const { capture, asked, tracks, reading, heard } = setUp();
    await capture.set(CLOSED);
    expect(asked).toEqual([]);
    await capture.set(open());
    expect([asked, reading.count]).toEqual([[undefined], 1]);
    reading.onSamples(Float32Array.of(1));
    expect(heard).toHaveLength(1);
    await capture.set(open());
    expect(asked).toHaveLength(1);
    await capture.set(CLOSED);
    expect([tracks[0]?.isStopped, reading.count]).toEqual([true, 0]);
  });

  test("the one the user chose opens, and the system's when that is not connected", async () => {
    const { capture, asked, tracks, devices, plug, changes } = setUp();
    await capture.set(open('USB'));
    expect(asked).toEqual(['id of USB']);
    await capture.set(open('Gone'));
    expect(asked).toEqual(['id of USB', undefined]);
    expect(tracks[0]?.isStopped).toBe(true);
    devices.names = ['Built-in', 'Gone'];
    plug();
    await settled();
    expect(asked).toEqual(['id of USB', undefined, 'id of Gone']);
    plug();
    await settled();
    expect(asked).toHaveLength(3);
    expect(changes()).toBe(2);
  });

  test('one that is unplugged leaves its place to another, and is told when there is none', async () => {
    const { capture, asked, tracks, devices, lost } = setUp();
    await capture.set(open('USB'));
    devices.names = ['Built-in'];
    tracks[0]?.dispatchEvent(new Event('ended'));
    await settled();
    expect([asked.at(-1), lost]).toEqual([undefined, []]);
    devices.refusal = 'NotFoundError';
    tracks[1]?.dispatchEvent(new Event('ended'));
    await settled();
    expect(lost).toEqual(['unplugged']);
    devices.refusal = null;
    await capture.set(open('USB'));
    expect(asked).toHaveLength(4);
  });

  test('a microphone that is let go and ends says nothing', async () => {
    const { capture, tracks, asked, lost } = setUp();
    await capture.set(open());
    await capture.set(CLOSED);
    tracks[0]?.dispatchEvent(new Event('ended'));
    await settled();
    expect([asked.length, lost]).toEqual([1, []]);
  });

  test('why it does not open is told', async () => {
    for (const [name, why] of [
      ['NotAllowedError', 'denied'],
      ['NotFoundError', 'missing'],
      ['NotReadableError', 'failed'],
    ] as const) {
      const { capture, devices, lost, reading } = setUp();
      devices.refusal = name;
      await capture.set(open());
      expect([lost, reading.count]).toEqual([[why], 0]);
    }
  });

  test('one whose audio cannot be read is let go, and told: nothing would show that it is open', async () => {
    const { capture, tracks, reading, lost, asked } = setUp();
    reading.why = new Error('The stream has no audio.');
    await capture.set(open());
    expect([tracks[0]?.isStopped, lost]).toEqual([true, ['failed']]);
    tracks[0]?.dispatchEvent(new Event('ended'));
    await settled();
    expect(asked).toHaveLength(1);
  });

  test('one that opens after nobody wants it any more is let go at once', async () => {
    const { capture, tracks, reading, lost, devices } = setUp();
    const opening = capture.set(open());
    await capture.set(CLOSED);
    await opening;
    expect([tracks[0]?.isStopped, reading.count, lost]).toEqual([true, 0, []]);
    devices.refusal = 'NotFoundError';
    const failing = capture.set(open());
    await capture.set(CLOSED);
    await failing;
    expect(lost).toEqual([]);
  });

  test('a page that goes away lets it go', async () => {
    const { capture, tracks, plug, changes } = setUp();
    await capture.set(open());
    capture.dispose();
    plug();
    expect([tracks[0]?.isStopped, changes()]).toEqual([true, 0]);
  });
});
