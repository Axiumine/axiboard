// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The work of the engine's own process: it loads the models once, cuts each
// microphone's audio into pieces and turns them into text, one at a time. What
// it hears stays here: only text leaves, and when the app is always listening
// only the text that calls it.
import { messageOf } from '../../common/unknown-values';
import { isToEngine } from './engine-protocol';
import type { FromEngine, StreamMode, ToEngine } from './engine-protocol';
import type { SpeechLibrary, SpeechModelsInUse } from './library';
import { PieceCutter } from './pieces';
import type { Piece } from './pieces';
import { repeatsVocabulary } from './vocabulary';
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
  cutter: PieceCutter;
  /** Ends its work: it was dropped, or it failed. */
  ended: AbortController;
  said: string[];
  /** Called by its name alone, the app takes what begins before this sample. */
  waitsUntil: number;
}

/** How long after its name alone the app waits for the rest: 8 seconds, in samples. */
const WAIT = 8 * 16_000;

const isOver = (stream: Stream): boolean => stream.ended.signal.aborted;

/** Runs what it is given one after the other. Nothing it is given may fail. */
class Turns {
  private last: Promise<void> = Promise.resolve();

  take(work: () => void | Promise<void>): Promise<void> {
    this.last = this.last.then(work);
    return this.last;
  }
}

class EngineServer {
  private readonly port: EnginePort;
  private readonly library: SpeechLibrary;
  private readonly streams = new Map<number, Stream>();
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
    if (message.type === 'drop') this.end(message.stream);
    else void this.hearing.take(() => this.handle(message));
  }

  private async handle(message: Exclude<ToEngine, { type: 'drop' }>): Promise<void> {
    switch (message.type) {
      case 'probe': return this.orUnusable(async () => { this.port.postMessage({ type: 'probed', gpu: await this.library.hasGpu() }); });
      case 'load': return this.orUnusable(async () => {
        this.models = await this.library.load(message);
        this.port.postMessage({ type: 'loaded' });
      });
      case 'audio': return this.hear(message.stream, message.samples);
      case 'open': this.open(message); break;
      case 'close': this.close(message.stream); break;
    }
  }

  private async orUnusable(work: () => Promise<void>): Promise<void> {
    try { await work(); } catch (err) { this.port.postMessage({ type: 'unusable', message: messageOf(err) }); }
  }

  private open({ stream: id, mode, language, vocabulary }: Extract<ToEngine, { type: 'open' }>): void {
    const { models } = this;
    if (!models) return;
    const cutter = new PieceCutter({
      detector: models.detector(),
      onPiece: (piece) => { void this.writing.take(() => this.write(stream, piece, models)); },
      onVoice: (speaking) => { this.port.postMessage({ type: 'voice', stream: id, speaking }); },
    });
    const stream: Stream = { id, mode, language, vocabulary, cutter, ended: new AbortController(), said: [], waitsUntil: -1 };
    this.streams.set(id, stream);
  }

  private async hear(id: number, samples: Float32Array): Promise<void> {
    const stream = this.streams.get(id);
    if (!stream) return;
    try { await stream.cutter.feed(samples); } catch (err) { this.fail(stream, err); }
  }

  private close(id: number): void {
    const stream = this.streams.get(id);
    if (!stream) return;
    stream.cutter.end();
    void this.writing.take(() => {
      if (isOver(stream)) return;
      this.streams.delete(id);
      this.port.postMessage({ type: 'closed', stream: id, text: stream.said.join(' ') });
    });
  }

  private end(id: number): void {
    this.streams.get(id)?.ended.abort();
    this.streams.delete(id);
  }

  private fail(stream: Stream, err: unknown): void {
    if (isOver(stream)) return;
    this.end(stream.id);
    this.port.postMessage({ type: 'failed', stream: stream.id, message: messageOf(err) });
  }

  private async write(stream: Stream, piece: Piece, models: SpeechModelsInUse): Promise<void> {
    if (isOver(stream)) return;
    try {
      const { language, vocabulary, ended } = stream;
      const text = await models.transcribe(piece.samples, { vocabulary, signal: ended.signal, ...(language ? { language } : {}) });
      if (!isOver(stream) && text && !repeatsVocabulary(text, vocabulary)) this.tell(stream, piece, text);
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
    else if (from <= stream.waitsUntil) this.port.postMessage({ type: 'text', stream: stream.id, text, from });
    stream.waitsUntil = wanted === '' ? piece.to + WAIT : -1;
  }
}

/** Do the work of the engine's process for the app at the other end of `port`. */
export function serveEngine(port: EnginePort, library: SpeechLibrary): void {
  const server = new EngineServer(port, library);
  port.onMessage((message) => { if (isToEngine(message)) server.receive(message); });
}
