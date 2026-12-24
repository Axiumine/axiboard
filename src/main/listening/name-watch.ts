// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wait for the app's name, while always listening is on. What does not
// begin with it stays in the engine's process, where it is thrown away. An
// engine or a microphone that falls is opened again, later each time, until it
// works: always listening is a promise that somebody listens, or says why not.
import type { Microphone, MicrophoneEvent } from '../speech/microphone';
import type { OpenEngine } from './take';

export interface NameWatchDeps {
  open: OpenEngine;
  onCommand: (command: { text: string; startedAt: number }) => void;
  onChange: () => void;
}

const FIRST_WAIT = 1000;
const LONGEST_WAIT = 60_000;
/** After the name alone, the engine takes the next words for so long. */
const CALLED_FOR = 8000;

export class NameWatch {
  isReady = false;
  isSpeaking = false;
  /** The name was said alone, and the rest is waited for. */
  isCalled = false;
  problem: string | null = null;
  private readonly deps: NameWatchDeps;
  private engine: Microphone | null = null;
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
    const engine = this.deps.open({ mode: 'calls', onEvent: (event) => { if (this.engine === engine) this.hear(event); } });
    this.engine = engine;
  }

  private letGo(): void {
    clearTimeout(this.again);
    clearTimeout(this.called);
    const { engine } = this;
    this.engine = null;
    this.isReady = false;
    this.isSpeaking = false;
    this.isCalled = false;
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
      case 'skipped': break; // Said to nobody, most of the time.
      case 'failed': this.fail(event.message); return;
      default: this.hearWords(event);
    }
    this.deps.onChange();
  }

  private hearWords({ text, startedAt }: { text: string; startedAt: number }): void {
    clearTimeout(this.called);
    this.isCalled = text === '';
    if (text !== '') {
      this.deps.onCommand({ text, startedAt });
      return;
    }
    this.called = setTimeout(() => {
      this.isCalled = false;
      this.deps.onChange();
    }, CALLED_FOR);
  }
}
