// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Cuts what a microphone hears into pieces for an engine, one for each stretch
// of speech. Nothing without a voice in it ever gets to an engine: given
// silence, a hum or the clicks of the keys, one writes words nobody said.
import type { VoiceDetector } from './library';

/** What a microphone gives: samples per second, one channel. */
const RATE = 16_000;
/** The voice detector answers for this many samples at a time. */
const FRAME = 512;
const samplesIn = (ms: number): number => (ms * RATE) / 1000;

const VOICE = 0.5;
/** The detector is sure of a voice a moment after it begins: without the audio before that, mistakes double. */
const BEFORE = samplesIn(500);
const AFTER = samplesIn(200);
/** A pause this long ends a piece. */
const PAUSE = samplesIn(600);
/** A speech this long is cut at a shorter pause, and at none when it lasts twice as much: an engine takes a piece whole. */
const LONG = samplesIn(25_000);
const SHORT_PAUSE = samplesIn(200);
const LONGEST = samplesIn(50_000);
/** A voice shorter than this is a click or a whistle. "Sì" and "no" last from 220 ms, and answer the app's questions. */
const LEAST_VOICE = samplesIn(100);

/** Where a voice begins and ends, in samples since the microphone was opened. */
interface Stretch {
  from: number;
  to: number;
}

const isVoice = ({ from, to }: Stretch): boolean => to - from >= LEAST_VOICE;

export interface Piece extends Stretch {
  samples: Float32Array;
}

interface PieceCutterDeps {
  detector: VoiceDetector;
  onPiece: (piece: Piece) => void;
  /** A voice began, or ended. Not of what is too short to be one. */
  onVoice: (speaking: boolean) => void;
  /** The longest piece the engine takes, in samples, for one that does not take any. */
  most?: number;
}

/** The last audio heard, by its place since the microphone was opened. */
class Heard {
  private chunks: { at: number; samples: Float32Array }[] = [];
  private length = 0;

  add(samples: Float32Array): void {
    this.chunks.push({ at: this.length, samples });
    this.length += samples.length;
  }

  forgetBefore(at: number): void {
    this.chunks = this.chunks.filter((chunk) => chunk.at + chunk.samples.length > at);
  }

  slice(from: number, to: number): Float32Array {
    const end = Math.min(to, this.length);
    const out = new Float32Array(end - from);
    for (const { at, samples } of this.chunks) {
      if (at < end) out.set(samples.subarray(Math.max(0, from - at), end - at), Math.max(0, at - from));
    }
    return out;
  }
}

export class PieceCutter {
  private readonly deps: PieceCutterDeps;
  /** As LONG and LONGEST, for this engine. */
  private readonly long: number;
  private readonly longest: number;
  private readonly heard = new Heard();
  private frames = 0;
  /** The voice that is open: where it began and where it was last heard. */
  private voice: Stretch | null = null;
  /** Where the last piece ended: the next one takes no audio before it. */
  private given = 0;

  constructor(deps: PieceCutterDeps) {
    this.deps = deps;
    this.long = deps.most === undefined ? LONG : deps.most / 2;
    this.longest = deps.most === undefined ? LONGEST : deps.most - BEFORE - AFTER;
  }

  async feed(samples: Float32Array): Promise<void> {
    this.heard.add(samples);
    for (const probability of await this.deps.detector.probabilities(samples)) this.frame(probability >= VOICE);
    this.heard.forgetBefore((this.voice?.from ?? this.frames * FRAME) - BEFORE);
  }

  /** No more audio comes: what is open is given as it is. */
  end(): void {
    if (this.voice) this.give(this.voice);
  }

  private frame(speaking: boolean): void {
    const from = this.frames * FRAME;
    this.frames += 1;
    const to = this.frames * FRAME;
    if (speaking) this.speaks(from, to);
    if (!this.voice) return;
    const lasted = this.voice.to - this.voice.from;
    const silence = to - this.voice.to;
    if (silence >= (lasted >= this.long ? SHORT_PAUSE : PAUSE) || lasted >= this.longest) this.give(this.voice);
  }

  private speaks(from: number, to: number): void {
    const wasVoice = this.voice !== null && isVoice(this.voice);
    this.voice = { from: this.voice?.from ?? from, to };
    if (!wasVoice && isVoice(this.voice)) this.deps.onVoice(true);
  }

  private give({ from, to }: Stretch): void {
    this.voice = null;
    if (!isVoice({ from, to })) return;
    this.deps.onVoice(false);
    const start = Math.max(from - BEFORE, this.given);
    // After a cut without a pause the voice goes on: what follows belongs to the next piece.
    const end = to - from >= this.longest ? to : to + AFTER;
    this.given = end;
    this.deps.onPiece({ samples: this.heard.slice(start, end), from, to });
  }
}
