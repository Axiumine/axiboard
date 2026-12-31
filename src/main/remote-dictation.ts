// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation from a paired phone or Axiboard Remote: its microphone's sound
// comes here a piece at a time, and goes back as text for the device to put in
// the field its user is writing in. It is text and nothing more: no words said
// there start anything here. The sound and the text are only in memory, and
// neither gets into a log, an error or a file.
import { DICTATION_MS, DICTATION_RATE, type Dictated } from '../../shared/src/dictation';
import { allow } from './remote-api';
import { isInt, type Check } from './remote-checks';
import type { ClientHandle } from './remote-server';
import { SpeechError } from './speech/microphone';
import type { Microphone, SpeechFailure } from './speech/microphone';
import type { Speech } from './speech/service';

const DICTATION_ID = /^[A-Za-z0-9_-]{16,64}$/;
const BYTES_IN_A_SAMPLE = 2;
/** A second of sound: a device sends a quarter of that at a time. */
const MOST_BYTES = DICTATION_RATE * BYTES_IN_A_SAMPLE;
const MOST_BASE64 = Math.ceil(MOST_BYTES / 3) * 4;
/** Pieces kept while one before them is missing. */
const MOST_EARLY = 8;
/** A device's clock and this one's do not agree to the second. */
const MOST_SAMPLES = (DICTATION_MS / 1000 + 5) * DICTATION_RATE;
/** For a device that says nothing more: the pieces of a slow link may still be on their way. */
const OPEN_MS = DICTATION_MS + 30_000;
/** For the text, once all was said: the first dictation loads the engine too. */
const WRITING_MS = 120_000;
/** A window that sent sound since then still listens. A connection that fell without a word does not hold the next one back for longer. */
const STILL_LISTENS_MS = 5_000;
/** Twenty pieces a second, and the ones that waited for the link all together. */
const PIECE_MS = 50;
const TOGETHER = 50;

const OVER = 'This dictation is over.';
const STILL_WRITING = 'The computer is still writing what you said before. Try again in a moment.';
const IN_ANOTHER_WINDOW = 'Another window is listening. End the dictation there first.';
const LOST = 'Part of what you said did not arrive. Try again.';
const TOO_LONG = 'A dictation lasts two minutes at most.';
const TOO_FAST = 'The sound came too fast for a voice.';
const NOT_SOUND = 'This is not sound.';
/** In the app's own words: the engine's may hold a path, or what it heard. */
const FAILURES: Readonly<Record<SpeechFailure, string>> = {
  unavailable: 'This computer cannot write what you say.',
  'no-model': 'Download a dictation engine on the computer first.',
  'other-language': 'The dictation engine does not write the language chosen on the computer. Change one of them there, in Settings › Voice.',
  'engine-failed': 'Dictation stopped on the computer. Try again.',
  cancelled: 'The dictation was cancelled.',
};

const isId: Check = (value) => typeof value === 'string' && DICTATION_ID.test(value);
const isCount = isInt(0, Number.MAX_SAFE_INTEGER);
const isSound: Check = (value) => typeof value === 'string' && value.length > 0 && value.length <= MOST_BASE64 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);

interface Dictation {
  id: string;
  client: ClientHandle;
  microphone: Microphone;
  /** By a clock that nobody sets (performance.now). */
  startedAt: number;
  /** When its last piece came. */
  heardAt: number;
  /** The place of the piece that comes next, and the ones that came before their turn. */
  next: number;
  early: Map<number, Int16Array>;
  /** Pieces that came, and samples heard. */
  came: number;
  samples: number;
  isWriting: boolean;
  isPartial: boolean;
  failure: SpeechFailure | null;
  limit: NodeJS.Timeout | undefined;
}

function soundOf(base64: string): Int16Array {
  const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
  if (bytes.length % BYTES_IN_A_SAMPLE !== 0) throw new Error(NOT_SOUND);
  return new Int16Array(bytes.buffer);
}

class PhoneDictations {
  private readonly speech: Pick<Speech, 'open'>;
  /** One for each device, by its id. */
  private readonly dictations = new Map<string, Dictation>();

  constructor(speech: Pick<Speech, 'open'>) {
    this.speech = speech;
  }

  start(client: ClientHandle, id: string): void {
    const last = this.dictations.get(client.device.id);
    // The windows of Axiboard Remote are one device: what was said in one is not lost to another.
    if (last?.isWriting) throw new Error(STILL_WRITING);
    const now = performance.now();
    if (last && last.client !== client && now - last.heardAt < STILL_LISTENS_MS) throw new Error(IN_ANOTHER_WINDOW);
    if (last) this.end(last);
    const dictation: Dictation = {
      id,
      client,
      startedAt: now,
      heardAt: now,
      next: 0,
      early: new Map(),
      came: 0,
      samples: 0,
      isWriting: false,
      isPartial: false,
      failure: null,
      limit: undefined,
      microphone: this.speech.open({
        mode: 'dictation',
        onEvent: (event) => {
          if (event.type === 'skipped') dictation.isPartial = true;
          if (event.type === 'failed') dictation.failure = event.code;
        },
      }),
    };
    this.dictations.set(client.device.id, dictation);
    this.endAfter(dictation, OPEN_MS);
  }

  /** Hear the piece at place `at`. One that came already is let go; one before its turn waits for it. */
  take(client: ClientHandle, id: string, at: number, base64: string): void {
    const dictation = this.find(client, id);
    if (dictation.isWriting) throw new Error(OVER);
    dictation.heardAt = performance.now();
    const why = this.whyNotMore(dictation, at);
    if (why) {
      this.end(dictation);
      throw new Error(why);
    }
    if (at < dictation.next || dictation.early.has(at)) return;
    dictation.early.set(at, soundOf(base64));
    for (let sound = dictation.early.get(dictation.next); sound; sound = dictation.early.get(dictation.next)) {
      dictation.early.delete(dictation.next);
      dictation.next += 1;
      dictation.samples += sound.length;
      dictation.microphone.push(sound);
    }
  }

  /** All was said, in so many pieces: the text of it. */
  async finish(client: ClientHandle, id: string, pieces: number): Promise<Dictated> {
    const dictation = this.find(client, id);
    if (dictation.next !== pieces) {
      this.end(dictation);
      throw new Error(LOST);
    }
    dictation.isWriting = true;
    this.endAfter(dictation, WRITING_MS);
    const written = await dictation.microphone.close().then(
      (text) => ({ text }),
      // Only why, and nothing of the engine's own error.
      (err: unknown) => ({ failure: err instanceof SpeechError ? err.code : ('engine-failed' as const) }),
    );
    this.forget(dictation);
    if ('failure' in written) throw new Error(FAILURES[written.failure]);
    return { text: written.text, isPartial: dictation.isPartial };
  }

  cancel(client: ClientHandle, id: string): void {
    const dictation = this.dictations.get(client.device.id);
    if (dictation?.id === id) this.end(dictation);
  }

  /** A connection is gone: what was said through it has nowhere to go. */
  clientClosed(client: ClientHandle): void {
    const dictation = this.dictations.get(client.device.id);
    if (dictation?.client === client) this.end(dictation);
  }

  private find(client: ClientHandle, id: string): Dictation {
    const dictation = this.dictations.get(client.device.id);
    if (dictation?.id !== id) throw new Error(OVER);
    return dictation;
  }

  /** Why a dictation takes no more pieces; null when it does. */
  private whyNotMore(dictation: Dictation, at: number): string | null {
    dictation.came += 1;
    if (dictation.failure) return FAILURES[dictation.failure];
    if (dictation.came > TOGETHER + (performance.now() - dictation.startedAt) / PIECE_MS) return TOO_FAST;
    if (dictation.samples >= MOST_SAMPLES) return TOO_LONG;
    return at > dictation.next + MOST_EARLY ? LOST : null;
  }

  private endAfter(dictation: Dictation, ms: number): void {
    clearTimeout(dictation.limit);
    dictation.limit = setTimeout(() => {
      this.end(dictation);
    }, ms);
  }

  private end(dictation: Dictation): void {
    dictation.microphone.cancel();
    this.forget(dictation);
  }

  private forget(dictation: Dictation): void {
    clearTimeout(dictation.limit);
    if (this.dictations.get(dictation.client.device.id) === dictation) this.dictations.delete(dictation.client.device.id);
  }
}

const DONE = { ok: true };

/** Let the paired devices dictate with this computer's engine. */
export function offerDictation(speech: Pick<Speech, 'open' | 'isReady'>): PhoneDictations {
  const dictations = new PhoneDictations(speech);
  // Whether there is an engine now: without one a device shows no microphone.
  allow('get-dictation', [], { local: true, run: async () => ({ isReady: await speech.isReady().catch(() => false) }) });
  allow('start-dictation', [isId], {
    local: true,
    run: (client: ClientHandle, id: string) => {
      dictations.start(client, id);
      return DONE;
    },
  });
  allow('send-dictation-piece', [isId, isCount, isSound], {
    local: true,
    run: (client: ClientHandle, id: string, at: number, base64: string) => {
      dictations.take(client, id, at, base64);
      return DONE;
    },
  });
  allow('finish-dictation', [isId, isCount], { local: true, run: (client: ClientHandle, id: string, pieces: number) => dictations.finish(client, id, pieces) });
  allow('cancel-dictation', [isId], {
    local: true,
    run: (client: ClientHandle, id: string) => {
      dictations.cancel(client, id);
      return DONE;
    },
  });
  return dictations;
}
