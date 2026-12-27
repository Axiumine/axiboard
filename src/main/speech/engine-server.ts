// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The work of the engine's own process: it loads the models once, cuts each
// microphone's audio into pieces and turns them into text, one at a time. What
// it hears stays here: only text leaves, and when the app is always listening
// only the text that calls it.
import { messageOf } from '../../common/unknown-values';
import { isToEngine } from './engine-protocol';
import type { FromEngine, StreamMode, ToEngine } from './engine-protocol';
import type { SpeechLibrary, SpeechModelsInUse, VoiceDetector } from './library';
import { PieceCutter } from './pieces';
import type { Piece } from './pieces';
import { isTooMuchFor, repeatsVocabulary } from './vocabulary';
import { afterName } from './wake';

interface EnginePort {
  postMessage: (message: FromEngine) => void;
  onMessage: (listener: (message: unknown) => void) => void;
}

interface Stream {
  id: number;
  mode: StreamMode;
  language: string | undefined;
  vocabulary: string[];
  detector: VoiceDetector;
  cutter: PieceCutter;
  /** The pieces that are still to be written. */
  waiting: Piece[];
  /** Ends its work: it was dropped, or it failed. */
  ended: AbortController;
  said: string[];
  /** Called by its name alone, the app takes what begins before this sample. */
  waitsUntil: number;
}

/** How long after its name alone the app waits for the rest: 8 seconds, in samples. */
const WAIT = 8 * 16_000;
/** An engine slower than the voice would fall behind without end: past this many pieces the oldest one goes. */
const MOST_WAITING = 8;
const msOf = ({ from, to }: Piece): number => (to - from) / 16;

const isOver = (stream: Stream): boolean => stream.ended.signal.aborted;

/** Runs what it is given one after the other. What fails does not stop what comes after. */
class Turns {
  private last: Promise<void> = Promise.resolve();

  take(work: () => void | Promise<void>): Promise<void> {
    const done = this.last.then(work);
    this.last = done.catch(() => {
      /* whoever gave it says so */
    });
    return done;
  }
}

class EngineServer {
  private readonly port: EnginePort;
  private readonly library: SpeechLibrary;
  private readonly streams = new Map<number, Stream>();
  /** Dropped before their turn to open came: they never do. */
  private readonly dropped = new Set<number>();
  /** Closed, with something still to write. */
  private readonly closing = new Map<number, Stream>();
  // Two queues, as finding the voice must go on while a piece is being transcribed.
  private readonly hearing = new Turns();
  private readonly writing = new Turns();
  private models: SpeechModelsInUse | null = null;

  constructor(port: EnginePort, library: SpeechLibrary) {
    this.port = port;
    this.library = library;
  }

  receive(message: ToEngine): void {
    // At once, to free the engine; everything else in the order it came, after the models are loaded.
    if (message.type === 'drop') this.drop(message.stream);
    else void this.hearing.take(() => this.handle(message));
  }

  private async handle(message: Exclude<ToEngine, { type: 'drop' }>): Promise<void> {
    switch (message.type) {
      case 'probe':
        return this.orUnusable(async () => {
          this.port.postMessage({ type: 'probed', gpu: await this.library.hasGpu() });
        });
      case 'load':
        return this.orUnusable(async () => {
          this.models = await this.library.load(message);
          this.port.postMessage({ type: 'loaded' });
        });
      case 'audio':
        return this.hear(message.stream, message.samples);
      case 'open':
        this.open(message);
        break;
      case 'close':
        this.close(message.stream);
        break;
    }
  }

  private async orUnusable(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err) {
      this.port.postMessage({ type: 'unusable', message: messageOf(err) });
    }
  }

  private open({ stream: id, mode, language, vocabulary }: Extract<ToEngine, { type: 'open' }>): void {
    const { models } = this;
    if (!models || this.dropped.has(id)) return;
    try {
      const detector = models.detector();
      const cutter = new PieceCutter({
        detector,
        ...(models.most !== undefined && { most: models.most }),
        onPiece: (piece) => {
          this.queue(stream, piece, models);
        },
        onVoice: (speaking) => {
          this.port.postMessage({ type: 'voice', stream: id, speaking });
        },
      });
      const stream: Stream = { id, mode, language, vocabulary, detector, cutter, waiting: [], ended: new AbortController(), said: [], waitsUntil: -1 };
      this.streams.set(id, stream);
      this.port.postMessage({ type: 'opened', stream: id });
    } catch (err) {
      this.port.postMessage({ type: 'failed', stream: id, message: messageOf(err) });
    }
  }

  private queue(stream: Stream, piece: Piece, models: SpeechModelsInUse): void {
    stream.waiting.push(piece);
    if (stream.waiting.length <= MOST_WAITING) {
      void this.writing.take(() => this.write(stream, models));
      return;
    }
    // The turn of the one that goes is there for the next.
    stream.waiting.shift();
    this.port.postMessage({ type: 'skipped', stream: stream.id });
  }

  private async hear(id: number, samples: Float32Array): Promise<void> {
    const stream = this.streams.get(id);
    if (!stream) return;
    try {
      await stream.cutter.feed(samples);
    } catch (err) {
      this.fail(stream, err);
    }
  }

  private close(id: number): void {
    const stream = this.streams.get(id);
    if (!stream) return;
    stream.cutter.end();
    stream.detector.dispose();
    // It hears no more, and can still be dropped until it is written.
    this.closing.set(id, stream);
    this.streams.delete(id);
    void this.writing.take(() => {
      this.closing.delete(id);
      if (isOver(stream)) return;
      this.port.postMessage({ type: 'closed', stream: id, text: stream.said.join(' ') });
    });
  }

  private drop(id: number): void {
    this.closing.get(id)?.ended.abort();
    this.end(id);
    this.dropped.add(id);
    // By then whatever was sent before it has had its turn.
    void this.hearing.take(() => {
      this.dropped.delete(id);
    });
  }

  /** It hears no more, and what it said is not wanted. */
  private end(id: number): void {
    const stream = this.streams.get(id);
    if (!stream) return;
    this.streams.delete(id);
    stream.ended.abort();
    // After the audio it is at work on.
    void this.hearing.take(() => {
      stream.detector.dispose();
    });
  }

  private fail(stream: Stream, err: unknown): void {
    if (isOver(stream)) return;
    stream.ended.abort();
    this.end(stream.id);
    this.port.postMessage({ type: 'failed', stream: stream.id, message: messageOf(err) });
  }

  private async write(stream: Stream, models: SpeechModelsInUse): Promise<void> {
    const piece = stream.waiting.shift();
    if (!piece || isOver(stream)) return;
    try {
      const { language, vocabulary, ended } = stream;
      const text = await models.transcribe(piece.samples, { vocabulary, signal: ended.signal, ...(language ? { language } : {}) });
      if (!isOver(stream) && text && !isTooMuchFor(text, msOf(piece)) && !repeatsVocabulary(text, vocabulary)) this.tell(stream, piece, text);
    } catch (err) {
      this.fail(stream, err);
    }
  }

  private tell(stream: Stream, piece: Piece, text: string): void {
    const { from } = piece;
    if (stream.mode === 'dictation') {
      stream.said.push(text);
      this.port.postMessage({ type: 'text', stream: stream.id, text, from });
      return;
    }
    const wanted = afterName(text);
    if (wanted !== null) this.port.postMessage({ type: 'called', stream: stream.id, text: wanted, from });
    else if (stream.mode === 'all' || from <= stream.waitsUntil) this.port.postMessage({ type: 'text', stream: stream.id, text, from });
    stream.waitsUntil = wanted === '' ? piece.to + WAIT : -1;
  }
}

/** Do the work of the engine's process for the app at the other end of `port`. */
export function serveEngine(port: EnginePort, library: SpeechLibrary): void {
  const server = new EngineServer(port, library);
  port.onMessage((message) => {
    if (isToEngine(message)) server.receive(message);
  });
}
