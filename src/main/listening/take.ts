// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One use of the microphone, from its opening to the text of the last word: a
// command, a dictation or a try. It closes by itself when nobody speaks, but
// for a dictation that goes on until the user stops it. The
// models may take seconds to load, and no voice is found before: until then
// silence means nothing.
import type { StreamMode } from '../speech/engine-protocol';
import type { Microphone, MicrophoneEvent } from '../speech/microphone';

export type TakeMode = 'command' | 'dictation' | 'test';

export type OpenEngine = (request: { mode: StreamMode; onEvent: (event: MicrophoneEvent) => void }) => Microphone;

export interface TakeHandlers {
  /** A sentence, while the rest is still being said. */
  onText?: (text: string) => void;
  /** Nobody is in front of the computer any more, for this reason: what was said before may still come, then the end. */
  onCut?: (why: string) => void;
  /** All is written; or why it is not. Not called for one that was thrown away. */
  onEnd: (end: { text: string; startedAt: number; problem: string | null }) => void;
  /** Something of what it shows changed. */
  onChange: () => void;
}

/** In milliseconds; null for a silence that ends nothing. The engine calls it a silence after 600 of its own. */
interface Times {
  afterVoice: number | null;
  noVoice: number | null;
  longest: number;
}

const TIMES: Readonly<Record<TakeMode, Times>> = {
  command: { afterVoice: 600, noVoice: 8000, longest: 60_000 },
  dictation: { afterVoice: 15_000, noVoice: 15_000, longest: 10 * 60_000 },
  test: { afterVoice: 15_000, noVoice: 15_000, longest: 60_000 },
};

/** Its sign and its bar are in sight all along, and the user stops it. */
const UNTIL_STOP: Times = { afterVoice: null, noVoice: null, longest: TIMES.dictation.longest };

export const TOO_SLOW = 'This computer is too slow for the engine: a sentence was lost.';

export class Take {
  readonly mode: TakeMode;
  /** The engine can hear. */
  isReady = false;
  isSpeaking = false;
  /** The microphone is no longer its own: it writes the end, or is over. */
  isClosed = false;
  problem: string | null = null;
  private readonly handlers: TakeHandlers;
  private readonly times: Times;
  private readonly engine: Microphone;
  private startedAt: number | null = null;
  private isOver = false;
  private cutBy: string | null = null;
  private silence: NodeJS.Timeout | undefined;
  private readonly longest: NodeJS.Timeout;

  constructor(mode: TakeMode, open: OpenEngine, handlers: TakeHandlers, isUntilStop = false) {
    this.mode = mode;
    this.times = isUntilStop ? UNTIL_STOP : TIMES[mode];
    this.handlers = handlers;
    this.longest = setTimeout(() => {
      this.finish();
    }, this.times.longest);
    this.engine = open({
      mode: 'dictation',
      onEvent: (event) => {
        this.hear(event);
      },
    });
  }

  push(samples: Float32Array): void {
    this.engine.push(samples);
  }

  /** No more audio: what was said is written, then it is over. */
  finish(): void {
    if (this.isClosed) return;
    this.stopHearing();
    this.engine.close().then(
      (text) => {
        this.end(text, this.cutBy);
      },
      () => {
        /* told by its `failed` event */
      },
    );
    this.handlers.onChange();
  }

  /** As finish(), when it was not the user who ended it: the end says why. One that is over already ends as it would have. */
  cut(why: string): void {
    if (this.isClosed) return;
    this.cutBy = why;
    this.handlers.onCut?.(why);
    this.finish();
  }

  /** Throw away what was said. Nobody is told: it is for a command, which nobody waits for. */
  cancel(): void {
    this.stopHearing();
    this.isOver = true;
    this.engine.cancel();
  }

  fail(problem: string): void {
    this.stopHearing();
    this.engine.cancel();
    this.end('', problem);
  }

  private hear(event: MicrophoneEvent): void {
    if (this.isOver) return;
    switch (event.type) {
      case 'opened':
        this.isReady = true;
        this.closeAfter(this.times.noVoice);
        break;
      case 'voice':
        this.hearVoice(event.speaking);
        break;
      case 'skipped':
        this.problem = TOO_SLOW;
        break;
      case 'failed':
        this.fail(event.message);
        return;
      default:
        this.startedAt ??= event.startedAt;
        this.handlers.onText?.(event.text);
    }
    this.handlers.onChange();
  }

  private hearVoice(isSpeaking: boolean): void {
    this.isSpeaking = isSpeaking;
    if (isSpeaking) clearTimeout(this.silence);
    else this.closeAfter(this.times.afterVoice);
  }

  private closeAfter(ms: number | null): void {
    clearTimeout(this.silence);
    if (!this.isClosed && ms !== null)
      this.silence = setTimeout(() => {
        this.finish();
      }, ms);
  }

  private stopHearing(): void {
    this.isClosed = true;
    this.isSpeaking = false;
    clearTimeout(this.silence);
    clearTimeout(this.longest);
  }

  private end(text: string, problem: string | null): void {
    if (this.isOver) return;
    this.isOver = true;
    this.handlers.onEnd({ text, startedAt: this.startedAt ?? 0, problem });
  }
}
