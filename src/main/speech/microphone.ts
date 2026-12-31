// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One microphone, on this computer or on the phone, from its opening to its
// end. It can be fed at once: what comes while the engine is chosen and started
// waits its turn, so the first words are never lost.
import { messageOf } from '../../common/unknown-values';
import type { EngineProcess } from './engine-process';
import type { StreamEvent } from './engine-protocol';

/** unavailable: no dictation on this computer; no-model: the engine is still to be downloaded; other-language: it does not write the one the user chose; engine-failed: it fell, or was changed meanwhile. */
export type SpeechFailure = 'unavailable' | 'no-model' | 'other-language' | 'engine-failed' | 'cancelled';

export class SpeechError extends Error {
  readonly code: SpeechFailure;

  constructor(code: SpeechFailure, message: string) {
    super(message);
    this.name = 'SpeechError';
    this.code = code;
  }
}

export type MicrophoneEvent =
  /** The engine is loaded, and hears. What came before is not lost: it hears that first. */
  | { type: 'opened' }
  /** A voice is heard, or no longer. */
  | { type: 'voice'; speaking: boolean }
  /** One more sentence. `startedAt`: when its voice began (Date.now), however late the engine wrote it. */
  | { type: 'text'; text: string; startedAt: number }
  /** Always listening: the app was called by its name, with what was said after it ('' for the name alone: a `text` may follow). */
  | { type: 'called'; text: string; startedAt: number }
  /** A sentence was lost: the engine is slower than the voice. */
  | { type: 'skipped' }
  /** It is over, and nothing more comes. */
  | { type: 'failed'; code: SpeechFailure; message: string };

export interface Microphone {
  /** Audio at 16 kHz, one channel, in pieces of any length: numbers from -1 to 1, or 16-bit ones. The array must not change afterwards. */
  push: (samples: Float32Array | Int16Array) => void;
  /** No more audio: the whole text, once it is written. It rejects with a SpeechError. */
  close: () => Promise<string>;
  /** Throw away what was said. */
  cancel: () => void;
}

const LARGEST_16_BIT = 32_768;

const asNumbers = (samples: Float32Array | Int16Array): Float32Array => (samples instanceof Float32Array ? samples : Float32Array.from(samples, (value) => value / LARGEST_16_BIT));

const SAMPLES_IN_A_MS = 16;
/** Some minutes of audio, more than the longest sentence and the wait for its text. */
const MARKS = 4096;

/** When each sample came in: the engine names a voice by its place in the audio, which stops when the microphone does. */
class SampleClock {
  private readonly now: () => number;
  private marks: { end: number; at: number }[] = [];
  private length = 0;

  constructor(now: () => number) {
    this.now = now;
  }

  heard(count: number): void {
    this.length += count;
    this.marks.push({ end: this.length, at: this.now() });
    if (this.marks.length > MARKS) this.marks.shift();
  }

  timeOf(sample: number): number {
    const mark = this.marks.find(({ end }) => end > sample);
    return mark ? mark.at - (mark.end - sample) / SAMPLES_IN_A_MS : this.now();
  }
}

type EngineStreams = Pick<EngineProcess, 'audio' | 'close' | 'drop'>;

/** What a microphone brings until it is over: each event told to `onEvent`, and the whole text, or why there is none. */
function createHearing(clock: SampleClock, onEvent: (event: MicrophoneEvent) => void) {
  let isOver = false;
  let finish: (text: string) => void;
  let giveUp: (err: SpeechError) => void;
  const outcome = new Promise<string>((resolve, reject) => {
    finish = resolve;
    giveUp = reject;
  });
  // Whoever only listens to the events is told there.
  outcome.catch(() => {
    /* told by the `failed` event, and by close() */
  });

  const fail = (err: SpeechError): void => {
    if (isOver) return;
    isOver = true;
    giveUp(err);
    if (err.code !== 'cancelled') onEvent({ type: 'failed', code: err.code, message: err.message });
  };
  const hear = (event: StreamEvent): void => {
    if (isOver) return;
    switch (event.type) {
      case 'closed':
        isOver = true;
        finish(event.text);
        break;
      case 'failed':
        fail(new SpeechError('engine-failed', event.message));
        break;
      case 'voice':
        onEvent({ type: 'voice', speaking: event.speaking });
        break;
      case 'opened':
      case 'skipped':
        onEvent({ type: event.type });
        break;
      default:
        onEvent({ type: event.type, text: event.text, startedAt: clock.timeOf(event.from) });
    }
  };
  return { outcome, fail, hear };
}

/** Open a microphone on the engine `start` gives a stream of; `onEvent` hears what it brings. */
export function openMicrophone(engine: EngineStreams, start: (onEvent: (event: StreamEvent) => void) => Promise<number>, onEvent: (event: MicrophoneEvent) => void, now: () => number = Date.now): Microphone {
  const clock = new SampleClock(now);
  const { outcome, fail, hear } = createHearing(clock, onEvent);
  const stream = start(hear).catch((err: unknown) => {
    fail(err instanceof SpeechError ? err : new SpeechError('engine-failed', messageOf(err)));
    return null;
  });
  const whenOpen = (work: (id: number) => void): void => {
    void stream.then((id) => {
      if (id !== null) work(id);
    });
  };

  return {
    push: (samples) => {
      clock.heard(samples.length);
      whenOpen((id) => {
        engine.audio(id, asNumbers(samples));
      });
    },
    close: () => {
      whenOpen((id) => {
        engine.close(id);
      });
      return outcome;
    },
    cancel: () => {
      fail(new SpeechError('cancelled', 'The dictation was cancelled'));
      whenOpen((id) => {
        engine.drop(id);
      });
    },
  };
}
