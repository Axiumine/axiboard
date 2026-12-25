// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wait for the app's name, while always listening is on. What does not
// begin with it stays in the engine's process, where it is thrown away. An
// engine or a microphone that falls is opened again, later each time, until it
// works: always listening is a promise that somebody listens, or says why not.
//
// While Axiboard does something that a word must be able to stop, each sentence
// goes to whoever does it instead, and none is a command.
import type { Microphone, MicrophoneEvent } from '../speech/microphone';
import { TOO_SLOW, type OpenEngine } from './take';

export interface NameWatchDeps {
  open: OpenEngine;
  onCommand: (command: { text: string; startedAt: number }) => void;
  onChange: () => void;
}

/** `isCalled`: after the app's name, which is not in the text. */
export interface HeardMeanwhile { text: string; startedAt: number; isCalled: boolean }

const FIRST_WAIT = 1000;
const LONGEST_WAIT = 60_000;
/** After the name alone, the engine takes the next words for so long. */
const CALLED_FOR = 8000;

export class NameWatch {
  isReady = false;
  isSpeaking = false;
  problem: string | null = null;
  private readonly deps: NameWatchDeps;
  private isNamed = false;
  private engine: Microphone | null = null;
  /** Who has every sentence now, instead of the wait for the name. */
  private meanwhile: { hear: (said: HeardMeanwhile) => void } | null = null;
  private isOn = false;
  private wait = FIRST_WAIT;
  private again: NodeJS.Timeout | undefined;
  private called: NodeJS.Timeout | undefined;

  constructor(deps: NameWatchDeps) {
    this.deps = deps;
  }

  /** It takes the audio now: not while it is off, or waits to open again. */
  get isHearing(): boolean {
    return this.engine !== null;
  }

  /** The name was said alone, and the command is waited for. */
  get isCalled(): boolean {
    return this.isNamed && this.meanwhile === null;
  }

  /** Each sentence is for somebody, with or without the name. */
  get isForStop(): boolean {
    return this.meanwhile !== null;
  }

  /** Each sentence goes to `hear`, and is no command, until the answer is called. It opens no microphone by itself. */
  during(hear: (said: HeardMeanwhile) => void): () => void {
    const own = { hear };
    this.meanwhile = own;
    this.restart();
    return () => {
      if (this.meanwhile !== own) return;
      this.meanwhile = null;
      this.restart();
    };
  }

  start(): void {
    if (this.isOn) return;
    this.isOn = true;
    this.open();
  }

  stop(): void {
    this.isOn = false;
    this.problem = null;
    this.wait = FIRST_WAIT;
    this.letGo();
  }

  /** Open again now, on the engine and the settings of now. */
  restart(): void {
    if (!this.isOn) return;
    this.stop();
    this.start();
  }

  push(samples: Float32Array): void {
    this.engine?.push(samples);
  }

  fail(problem: string): void {
    if (!this.isOn) return;
    this.letGo();
    this.problem = problem;
    this.again = setTimeout(() => {
      this.open();
      this.deps.onChange();
    }, this.wait);
    this.wait = Math.min(this.wait * 2, LONGEST_WAIT);
    this.deps.onChange();
  }

  private open(): void {
    const engine = this.deps.open({ mode: this.meanwhile ? 'all' : 'calls', onEvent: (event) => { if (this.engine === engine) this.hear(event); } });
    this.engine = engine;
  }

  private letGo(): void {
    clearTimeout(this.again);
    clearTimeout(this.called);
    const { engine } = this;
    this.engine = null;
    this.isReady = false;
    this.isSpeaking = false;
    this.isNamed = false;
    engine?.cancel();
  }

  private hear(event: MicrophoneEvent): void {
    switch (event.type) {
      case 'opened':
        this.isReady = true;
        this.problem = null;
        this.wait = FIRST_WAIT;
        break;
      case 'voice': this.isSpeaking = event.speaking; break;
      case 'skipped':
        // Said to nobody, most of the time; but now it may have been the word that stops.
        if (this.meanwhile) this.problem = TOO_SLOW;
        break;
      case 'failed': this.fail(event.message); return;
      default: this.hearWords(event);
    }
    this.deps.onChange();
  }

  private hearWords({ type, text, startedAt }: { type: 'text' | 'called'; text: string; startedAt: number }): void {
    clearTimeout(this.called);
    const isCalled = type === 'called' || this.isNamed;
    this.isNamed = text === '';
    if (text !== '') {
      if (this.meanwhile) {
        this.problem = null;
        this.meanwhile.hear({ text, startedAt, isCalled });
      } else this.deps.onCommand({ text, startedAt });
      return;
    }
    this.called = setTimeout(() => {
      this.isNamed = false;
      this.deps.onChange();
    }, CALLED_FOR);
  }
}
