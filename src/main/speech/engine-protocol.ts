// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app and the process of the speech engine say to each other. Audio
// goes one way and text the other; neither is written anywhere.
import { fieldsOf, holdsTexts, isList, isRecord } from '../../common/unknown-values';
import type { TinyAsrFiles } from './tinyasr';

/**
 * dictation: everything that is said is wanted, from a shortcut to its release or from the phone.
 * calls: always listening, and only what begins with the app's name is.
 * all: always listening while something is to be stopped with a word: each sentence goes on, and none is kept.
 */
export type StreamMode = 'dictation' | 'calls' | 'all';

/** `stream` is one microphone, from its opening to its end. */
export type ToEngine =
  | { type: 'probe' }
  /** `program`: what runs a Core ML model, whose folder is then `engine`. `tinyAsr`: what a model of TinyASR needs beside it. */
  | { type: 'load'; engine: string; detector: string; program?: string; tinyAsr?: TinyAsrFiles }
  | { type: 'open'; stream: number; mode: StreamMode; language?: string; vocabulary: string[] }
  | { type: 'audio'; stream: number; samples: Float32Array }
  | { type: 'close'; stream: number }
  | { type: 'drop'; stream: number };

/** What a stream tells: the models are loaded and it is heard, a voice begins or ends, a sentence, or that the app was called (with what was said after its name). `from`: where its voice begins, in samples since the microphone was opened. */
export type StreamEvent =
  | { type: 'opened'; stream: number }
  | { type: 'voice'; stream: number; speaking: boolean }
  | { type: 'text'; stream: number; text: string; from: number }
  | { type: 'called'; stream: number; text: string; from: number }
  /** A sentence was thrown away: the engine is slower than the voice, and too many waited. */
  | { type: 'skipped'; stream: number }
  | { type: 'closed'; stream: number; text: string }
  | { type: 'failed'; stream: number; message: string };

export type FromEngine =
  | { type: 'probed'; gpu: boolean }
  | { type: 'loaded' }
  /** The library does not open here, or the models do not load. */
  | { type: 'unusable'; message: string }
  | StreamEvent;

type Check = (value: unknown) => boolean;
type Shapes = Readonly<Record<string, Readonly<Record<string, Check>>>>;

const text: Check = (value) => typeof value === 'string';
const number: Check = (value) => typeof value === 'number';
const truth: Check = (value) => typeof value === 'boolean';
const textOrNone: Check = (value) => value === undefined || text(value);
const tinyAsr: Check = (value) => value === undefined || (holdsTexts(value, ['program', 'voice', 'languages']) && textOrNone(fieldsOf(value).usual));

const TO_ENGINE: Shapes = {
  probe: {},
  load: { engine: text, detector: text, program: textOrNone, tinyAsr },
  open: {
    stream: number,
    mode: (value) => value === 'dictation' || value === 'calls' || value === 'all',
    language: textOrNone,
    vocabulary: (value) => isList(value) && value.every(text),
  },
  audio: { stream: number, samples: (value) => value instanceof Float32Array },
  close: { stream: number },
  drop: { stream: number },
};

const FROM_ENGINE: Shapes = {
  probed: { gpu: truth },
  loaded: {},
  unusable: { message: text },
  opened: { stream: number },
  voice: { stream: number, speaking: truth },
  text: { stream: number, text, from: number },
  called: { stream: number, text, from: number },
  skipped: { stream: number },
  closed: { stream: number, text },
  failed: { stream: number, message: text },
};

function fits(value: unknown, shapes: Shapes): boolean {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  const shape = Object.entries(shapes).find(([type]) => type === value.type)?.[1];
  return shape !== undefined && Object.entries(shape).every(([name, check]) => check(value[name]));
}

export const isToEngine = (value: unknown): value is ToEngine => fits(value, TO_ENGINE);
export const isFromEngine = (value: unknown): value is FromEngine => fits(value, FROM_ENGINE);
