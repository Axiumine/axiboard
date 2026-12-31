// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's microphone and those who use it, one at a time: a command
// from the global shortcut, a dictation in a field, a try from the settings
// and, when nobody else does, the wait for the app's name. How the microphone
// was opened decides what becomes of the words, never the words themselves:
// a dictation starts nothing, whatever it says. The words go to whoever opened
// it and to nothing else: the state, which every page is told, has none.
import type { ListeningState } from '../../common/ipc/listening-api';
import { levelOf } from './level';
import { NameWatch, type HeardMeanwhile } from './name-watch';
import { Take } from './take';
import type { OpenEngine, TakeHandlers, TakeMode } from './take';

/** How the microphone was opened for what was said. 'hand': the user pressed the keys, or the button. 'name': it was open already, and a sound of the computer can say the app's name too. */
export type OpenedBy = 'hand' | 'name';

export interface VoiceCommand {
  text: string;
  startedAt: number;
  by: OpenedBy;
}

export interface ListenerDeps {
  /** The page that has the computer's microphone, and shows that it is open. */
  microphone: { open: () => void; close: () => void };
  /** The speech service's. */
  open: OpenEngine;
  onCommand: (command: VoiceCommand) => void;
  onState: (state: ListeningState) => void;
  /** Only how loud it is changed. */
  onLevel: () => void;
  now?: () => number;
}

/** Whoever dictates: the sentences one by one, and the end, with what went wrong. */
export interface DictationHandlers {
  onText: (text: string) => void;
  /** It was cut short, for this reason: what comes after was said before, and nobody sees where it goes. */
  onCut: (why: string) => void;
  onEnd: (problem: string | null) => void;
}

/** Why nobody is in front of the computer, or cannot see that the microphone is open: without its sign it must not be. */
export type Away = 'locked' | 'asleep' | 'unseen';

const BETWEEN_LEVELS_MS = 100;
const HEARD_NOTHING = 'Axiboard heard nothing.';
const CUT_SHORT: Readonly<Record<Away, string>> = {
  locked: 'The screen was locked, and the dictation ended.',
  asleep: 'The computer went to sleep, and the dictation ended.',
  unseen: 'The sign of the microphone was out of sight, and the dictation ended.',
};

export class Listener {
  private readonly deps: ListenerDeps;
  private readonly now: () => number;
  private readonly watch: NameWatch;
  private readonly away = new Set<Away>();
  private take: Take | null = null;
  private isAlwaysOn = false;
  private isOpen = false;
  private isHearing = false;
  private problem: string | null = null;
  private level = 0;
  private levelAt = 0;

  constructor(deps: ListenerDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.watch = new NameWatch({
      open: deps.open,
      onCommand: (said) => {
        deps.onCommand({ ...said, by: 'name' });
      },
      onChange: () => {
        this.update();
      },
    });
  }

  get state(): ListeningState {
    const { take, watch } = this;
    // A dictation that is still being written no longer has the microphone: who waits for the name does.
    const user = take && (this.isTaken() || !this.isAlwaysOn) ? take : watch;
    return {
      mode: user instanceof Take ? user.mode : (this.isAlwaysOn && 'always') || 'off',
      isHearing: this.isHearing,
      isReady: user.isReady,
      isSpeaking: user.isSpeaking,
      isWriting: take?.isClosed ?? false,
      isCalled: watch.isCalled,
      isForStop: this.isForStop(),
      isAlwaysOn: this.isAlwaysOn,
      level: this.level,
      problem: user.problem ?? this.problem,
    };
  }

  /** The global shortcut: open for a command, or end the one that is being said. */
  openCommand(): void {
    if (this.take?.mode === 'command' && !this.take.isClosed) {
      this.take.finish();
      return;
    }
    this.begin('command', {
      onEnd: ({ text, startedAt, problem }) => {
        this.problem = problem ?? (text === '' ? HEARD_NOTHING : null);
        if (text !== '') this.deps.onCommand({ text, startedAt, by: 'hand' });
      },
    });
  }

  /** Open for a dictation: what it gives back ends it. With `isUntilStop` no silence does. */
  openDictation(handlers: DictationHandlers, isUntilStop = false): () => void {
    return this.openFor('dictation', handlers, isUntilStop);
  }

  openTest(handlers: DictationHandlers): () => void {
    return this.openFor('test', handlers);
  }

  /** The user closes the microphone. A command is thrown away; a dictation keeps what was said. */
  close(): void {
    if (!this.dropCommand()) this.take?.finish();
    this.update();
  }

  setAlways(isOn: boolean): void {
    this.isAlwaysOn = isOn;
    this.update();
  }

  /** While Axiboard does something that a word must be able to stop: what always listening hears goes to `hear` alone, until the answer is called. */
  during(hear: (said: HeardMeanwhile) => void): () => void {
    const end = this.watch.during(hear);
    this.update();
    return () => {
      end();
      this.update();
    };
  }

  /** Another engine, language or microphone: whoever waits for the name does it with those. */
  refresh(): void {
    this.watch.restart();
    this.update();
  }

  setAway(why: Away, isAway: boolean): void {
    if (isAway) {
      this.away.add(why);
      if (!this.dropCommand()) this.take?.cut(CUT_SHORT[why]);
    } else this.away.delete(why);
    this.update();
  }

  /** What the microphone hears, at 16 kHz. */
  heard(samples: Float32Array): void {
    if (!this.isOpen) return;
    (this.isTaken() ? this.take : this.watch)?.push(samples);
    const isFirst = !this.isHearing;
    if (!isFirst && this.now() - this.levelAt < BETWEEN_LEVELS_MS) return;
    this.isHearing = true;
    this.levelAt = this.now();
    this.level = levelOf(samples);
    if (isFirst) this.deps.onState(this.state);
    else this.deps.onLevel();
  }

  /** It cannot be opened, for this reason. */
  refuse(problem: string): void {
    this.problem = problem;
    this.update();
  }

  /** Another microphone is there: whoever waits to open again does it now. */
  retry(): void {
    if (!this.watch.isHearing) this.refresh();
  }

  /** The microphone did not open, or is gone. */
  lost(problem: string): void {
    if (this.isTaken()) this.take?.fail(problem);
    this.watch.fail(problem);
  }

  dispose(): void {
    this.isAlwaysOn = false;
    this.take?.cancel();
    this.take = null;
    this.update();
  }

  /** Somebody speaks into the microphone; not one that is still being written. */
  private isTaken(): boolean {
    return this.take !== null && !this.take.isClosed;
  }

  /** What is heard now can only stop what Axiboard does. */
  private isForStop(): boolean {
    return this.isAlwaysOn && !this.isTaken() && this.watch.isForStop;
  }

  /** Throws away the command that is being said or written, if there is one. */
  private dropCommand(): boolean {
    if (this.take?.mode !== 'command') return false;
    this.take.cancel();
    this.take = null;
    return true;
  }

  private openFor(mode: TakeMode, { onText, onCut, onEnd }: DictationHandlers, isUntilStop = false): () => void {
    const handlers = {
      onText,
      onCut,
      onEnd: ({ problem }: { problem: string | null }) => {
        this.problem = problem;
        onEnd(problem);
      },
    };
    const take = this.begin(mode, handlers, isUntilStop);
    return () => {
      take.finish();
    };
  }

  private begin(mode: TakeMode, { onEnd, ...others }: Omit<TakeHandlers, 'onChange'>, isUntilStop = false): Take {
    this.take?.finish();
    // Who opens the microphone is there.
    this.away.clear();
    this.problem = null;
    // The engine has one voice to hear: the wait for the name begins again after.
    this.watch.stop();
    const handlers: TakeHandlers = {
      ...others,
      onEnd: (end) => {
        if (this.take === take) this.take = null;
        onEnd(end);
        this.update();
      },
      onChange: () => {
        this.update();
      },
    };
    const take: Take = new Take(mode, this.deps.open, handlers, isUntilStop);
    this.take = take;
    this.update();
    return take;
  }

  /** The microphone is open while somebody hears it, and then alone. */
  private update(): void {
    if (this.isAlwaysOn && !this.isTaken() && this.away.size === 0) this.watch.start();
    else this.watch.stop();
    const isWanted = this.isTaken() || this.watch.isHearing;
    if (isWanted !== this.isOpen) {
      this.isOpen = isWanted;
      if (isWanted) this.deps.microphone.open();
      else this.deps.microphone.close();
    }
    if (!isWanted) {
      this.level = 0;
      this.isHearing = false;
    }
    this.deps.onState(this.state);
  }
}
