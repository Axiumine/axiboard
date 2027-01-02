// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program that sees the screen of a Mac, and uses its mouse and keyboard
// (mac/screen), seen from the app: a program of its own, in the app's folder, so
// that the permissions for it are given to it alone. It starts at the first
// question, over a channel that only the two of them have, and stays: what the
// user unlocked with their password lasts as long as it does.
//
// When it does not start, what it ends with says why: 3, it could not be
// responsible for itself; 4, this is not the app it is in; 5, its files are not
// whole. With 0 it let go of all it had pressed. After any other end a button or
// a key may still be down, and another one is started that lets go of it.

import { spawn, type ChildProcessByStdio } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { isRecord } from '../../common/unknown-values';
import type { HandAct } from '../hands/acts';
import type { Permit } from '../hands/hands';
import type { On } from '../hands/performer';
import type { Point } from './coordinates';
import { isDebugged } from './debugged';
import { FrameReader, frameFor, type Frame } from './mac-frames';
import { SignedFor } from './signed-for';

const VERSION = 1;
/** macOS 14, by the number of its kernel: the first with what the program uses. */
const OLDEST_KERNEL = 23;
export const HELLO_MS = 20_000;
export const ANSWER_MS = 10_000;
/** It ended with something down that would not go up. */
export const HELD = 6;
/** It ends by itself within a second, whatever holds it up. */
export const END_MS = 1500;

export type MacCommand =
  | { do: 'windows' | 'ask-permission' | 'look-at-display' | 'stop' }
  | { do: 'unlock' | 'unlock-hands'; code: string }
  | { do: 'look'; window: string }
  | { do: 'allow'; app: string }
  | { do: 'allow'; display: true }
  | { do: 'phones' }
  | { do: 'meet-phone'; name: string; promise: string }
  | { do: 'add-phone'; key: string; number: string }
  | { do: 'remove-phone'; phone: string }
  | ({ do: 'text-to-sign'; hands: boolean; minutes: number } & ({ app: string } | { display: true }))
  | { do: 'signed'; phone: string; text: string; signature: string }
  | ({ do: 'unsign' } & ({ app: string } | { display: true }))
  | ({ do: 'begin' } & Permit)
  | { do: 'ask-to-act' | 'end' | 'front' | 'copies' | 'let-go' }
  | { do: 'under'; at: Point }
  | { do: 'what-is'; at?: Point }
  | { do: 'raise'; window: string }
  | { do: 'act'; act: HandAct; on: On };

export interface MacAnswer {
  fields: Record<string, unknown>;
  body: Buffer;
}

/** What this uses of the process. */
export interface ProgramChild {
  stdin: { write(bytes: Buffer): unknown; on(event: 'error', listener: () => void): unknown };
  stdout: { on(event: 'data', listener: (piece: Buffer) => void): unknown };
  on: { (event: 'exit', listener: (code: number | null) => void): unknown; (event: 'error', listener: () => void): unknown };
  kill(signal?: 'SIGKILL'): boolean;
}

/** It was not done, for one of the reasons of Refusal, in Messages.swift. */
class NotDone extends Error {
  readonly why: string;

  constructor(why: string) {
    super(`The program that sees the screen did not do it: ${why}`);
    this.why = why;
  }
}

/** Why it was not done; 'failed' for what the program did not say. */
export const whyOf = (thrown: unknown): string => (thrown instanceof NotDone ? thrown.why : 'failed');

const PASSED = ['HOME', 'USER', 'LOGNAME', 'TMPDIR', 'LANG'];

/** Starts it with a channel, and with nothing of the app's environment, which may hold keys. */
export function startProgram(file: string, env: NodeJS.ProcessEnv = process.env): ChildProcessByStdio<Writable, Readable, null> {
  return spawn(file, [], { stdio: ['pipe', 'pipe', 'ignore'], env: Object.fromEntries(PASSED.map((name) => [name, env[name]])) });
}

interface Host {
  execPath: string;
  release: string;
  exists: (file: string) => boolean;
}
export interface MacProgramFound {
  name: string;
  start: () => ProgramChild;
  isDebugged: () => boolean;
}

/** The program in the packed app that runs: its name in the settings of macOS, and how it starts; null where there is none. */
export function foundProgram({ execPath, release, exists }: Host = { execPath: process.execPath, release: os.release(), exists: fs.existsSync }): MacProgramFound | null {
  const name = `${path.basename(execPath)} Screen`;
  const file = path.join(path.dirname(path.dirname(execPath)), 'Helpers', `${name}.app`, 'Contents', 'MacOS', 'axiboard-screen');
  return Number.parseInt(release, 10) >= OLDEST_KERNEL && exists(file) ? { name, start: () => startProgram(file), isDebugged } : null;
}

interface Question {
  answer: (answer: MacAnswer) => void;
  fail: (err: NotDone) => void;
  timer: NodeJS.Timeout;
  does: string;
}
interface Running {
  child: ProgramChild;
  /** Its exit code; null when it was ended by force, or cannot be spoken to. */
  ended: Promise<number | null>;
  asked: Map<number, Question>;
  last: number;
  greeted: Promise<unknown>;
  /** The question of the system that is open, or the last there was: what is asked meanwhile waits for its end, and only then has its own time. */
  unlocking: Promise<unknown>;
  isUnlocked: boolean;
  isUnlockedToAct: boolean;
  hasActed: boolean;
  /** It was in the middle of an act when it was last heard of. */
  mayHold: boolean;
  /** Set once it was told to end. */
  ending?: NodeJS.Timeout;
}
interface MacProgramDeps {
  start: () => ProgramChild;
  /** What was unlocked has ended, and not by the app: the user stopped it in the menu bar, or the screen is locked. */
  stopped: () => void;
  /** Somebody is at the mouse or the keyboard while it may use them. */
  touched: () => void;
  /** Nothing is unlocked, and no hands begin, while this says so (debugged.ts). */
  isDebugged: () => boolean;
}

const isUnlock = (does: string): boolean => does === 'unlock' || does === 'unlock-hands';
/** The user is asked by the system, and may take their time: what is asked meanwhile waits. */
const isQuestion = (does: string): boolean => isUnlock(does) || does === 'add-phone' || does === 'remove-phone';
/** What opens something, or leads to it. */
const isOpening = (does: string): boolean => isQuestion(does) || does === 'begin' || does === 'text-to-sign' || does === 'signed';

export class MacProgram {
  /** What a phone signed for. It ends as what was unlocked does. */
  readonly signedFor = new SignedFor();
  private readonly deps: MacProgramDeps;
  private running: Running | null = null;
  /** Whether what one that is gone had down is up again. */
  private rescue = Promise.resolve(true);

  constructor(deps: MacProgramDeps) {
    this.deps = deps;
  }

  /**
   * Throws when it is not done (whyOf), or not within this time: a program that does not answer is ended. The question of the
   * system that the user leaves open is a no of theirs.
   */
  async ask(command: MacCommand, within = ANSWER_MS): Promise<MacAnswer> {
    if (isOpening(command.do) && this.isDebugged) throw new NotDone('debugged');
    const running = this.running ?? this.start();
    await running.greeted;
    if (isQuestion(command.do)) return this.unlock(running, command, within);
    await running.unlocking;
    return this.send(running, command, within);
  }

  get isDebugged(): boolean {
    return this.deps.isDebugged();
  }

  /** Whether the user unlocked the one that runs, and nothing locked it since. */
  get isUnlocked(): boolean {
    return this.running?.isUnlocked === true;
  }

  /** The same for the mouse and the keyboard. */
  get isUnlockedToAct(): boolean {
    return this.running?.isUnlockedToAct === true;
  }

  /** Whether nothing that these programs pressed is down any more, as far as they can tell. After a no it is tried once more. */
  async isAllUp(): Promise<boolean> {
    if (!(await this.rescue)) this.rescue = this.letGo();
    return this.rescue;
  }

  /** Nothing may be looked at any more, even while it waits for the password. */
  stop(): void {
    this.tell({ do: 'stop' });
  }

  /** At once, before all that waits its turn, and only to one that runs. */
  tell(command: { do: 'stop' | 'end' }): void {
    if (command.do === 'stop') this.signedFor.clear();
    if (this.running)
      this.send(this.running, command, ANSWER_MS).catch(() => {
        /* It has ended, and so has what it allowed. */
      });
  }

  /** Ends it, and what was unlocked with it. */
  leave(): void {
    const { running } = this;
    if (!running) return;
    running.ending = setTimeout(() => {
      running.child.kill('SIGKILL');
    }, END_MS);
    running.child.kill();
    this.forget(running);
  }

  private unlock(running: Running, command: MacCommand, within: number): Promise<MacAnswer> {
    const unlocked = running.unlocking.then(() => this.send(running, command, within));
    running.unlocking = unlocked.catch(() => {
      /* Whoever asked for it is told. */
    });
    return unlocked;
  }

  private start(): Running {
    const child = this.deps.start();
    const running: Running = {
      child,
      asked: new Map(),
      last: 0,
      greeted: Promise.resolve(),
      unlocking: Promise.resolve(),
      ended: new Promise((resolve) => {
        child.on('exit', resolve);
        child.on('error', () => {
          resolve(null);
        });
      }),
      isUnlocked: false,
      isUnlockedToAct: false,
      hasActed: false,
      mayHold: false,
    };
    this.running = running;
    const reader = new FrameReader();
    child.stdout.on('data', (piece) => {
      if (this.running === running) this.read(running, reader, piece);
    });
    // It has ended, as "exit" says.
    child.stdin.on('error', () => {
      /* Nothing to add. */
    });
    child.on('error', () => {
      this.forget(running);
    });
    child.on('exit', (code) => {
      this.gone(running, code);
    });
    running.greeted = this.send(running, { do: 'hello', version: VERSION }, HELLO_MS).catch((err: unknown) => {
      this.leave();
      throw err;
    });
    return running;
  }

  private send(running: Running, command: MacCommand | { do: 'hello'; version: number }, within: number): Promise<MacAnswer> {
    running.last += 1;
    const id = running.last;
    return new Promise((answer, fail) => {
      // It ended while this waited its turn.
      if (this.running !== running) {
        fail(new NotDone('failed'));
        return;
      }
      const late = (): void => {
        fail(new NotDone(isQuestion(command.do) ? 'not-unlocked' : 'failed'));
        this.leave();
      };
      running.asked.set(id, { answer, fail, timer: setTimeout(late, within), does: command.do });
      if (command.do === 'act') running.hasActed = true;
      running.child.stdin.write(frameFor({ id, ...command }));
    });
  }

  private read(running: Running, reader: FrameReader, piece: Buffer): void {
    try {
      for (const frame of reader.read(piece)) this.hear(running, frame);
    } catch {
      this.leave();
    }
  }

  private hear(running: Running, { head, body }: Frame): void {
    const fields: unknown = JSON.parse(head.toString());
    if (!isRecord(fields)) throw new Error('This is no answer.');
    if (fields.event === 'stopped') {
      [running.isUnlocked, running.isUnlockedToAct] = [false, false];
      this.signedFor.clear();
      this.deps.stopped();
    }
    if (fields.event === 'touched') this.deps.touched();
    const id = Number(fields.id);
    const question = running.asked.get(id);
    if (!question) return;
    running.asked.delete(id);
    clearTimeout(question.timer);
    if (fields.ok === true) {
      // At once, and not when whoever asked hears of it: the end of it may come right behind.
      if (isUnlock(question.does)) running.isUnlocked = true;
      if (question.does === 'unlock-hands') running.isUnlockedToAct = true;
      question.answer({ fields, body });
    } else question.fail(new NotDone(typeof fields.why === 'string' ? fields.why : 'failed'));
  }

  private gone(running: Running, code: number | null): void {
    clearTimeout(running.ending);
    const wasLeft = this.running !== running;
    this.forget(running);
    if (code === HELD && running.hasActed && !running.mayHold) this.rescue = this.letGo();
    // An act that failed with it says so itself.
    if (!wasLeft && running.isUnlocked && !running.mayHold) this.deps.stopped();
  }

  /** Of what one that is gone left down, by another that is started for this alone: it does it only as the first thing it is asked. */
  private letGo(): Promise<boolean> {
    const other = new MacProgram(this.deps);
    return other
      .ask({ do: 'let-go' })
      .then(
        () => true,
        () => false,
      )
      .finally(() => {
        other.leave();
      });
  }

  private forget(running: Running): void {
    if (this.running === running) {
      this.running = null;
      this.signedFor.clear();
    }
    if ([...running.asked.values()].some(({ does }) => does === 'act')) {
      running.mayHold = true;
      this.rescue = running.ended.then((code) => code === 0 || this.letGo());
    }
    for (const { fail, timer } of running.asked.values()) {
      clearTimeout(timer);
      fail(new NotDone('failed'));
    }
    running.asked.clear();
  }
}
