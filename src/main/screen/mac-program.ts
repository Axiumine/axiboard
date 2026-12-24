// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program that sees the screen of a Mac (mac/screen), seen from the app: a
// program of its own, in the app's folder, so that the permission to record the
// screen is given to it alone. It starts at the first question, over a channel
// that only the two of them have, and stays: what the user unlocked with their
// password lasts as long as it does.
//
// When it does not start, what it ends with says why: 3, it could not be
// responsible for itself; 4, this is not the app it is in; 5, its files are not whole.

import { spawn, type ChildProcessByStdio } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { isRecord } from '../../common/unknown-values';
import { FrameReader, frameFor, type Frame } from './mac-frames';

const VERSION = 1;
/** macOS 14, by the number of its kernel: the first with what the program uses. */
const OLDEST_KERNEL = 23;
export const HELLO_MS = 20_000;
export const ANSWER_MS = 10_000;

export type MacCommand =
  | { do: 'windows' | 'ask-permission' | 'unlock' | 'look-at-display' | 'stop' }
  | { do: 'look'; window: string }
  | { do: 'allow'; app: string }
  | { do: 'allow'; display: true };

export interface MacAnswer { fields: Record<string, unknown>; body: Buffer }

/** What this uses of the process. */
export interface ProgramChild {
  stdin: { write(bytes: Buffer): unknown; on(event: 'error', listener: () => void): unknown };
  stdout: { on(event: 'data', listener: (piece: Buffer) => void): unknown };
  on(event: 'exit' | 'error', listener: () => void): unknown;
  kill(): boolean;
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
  return spawn(file, [], { stdio: ['pipe', 'pipe', 'ignore'], env: Object.fromEntries(PASSED.map(name => [name, env[name]])) });
}

interface Host { execPath: string; release: string; exists: (file: string) => boolean }
export interface MacProgramFound { name: string; start: () => ProgramChild }

/** The program in the packed app that runs: its name in the settings of macOS, and how it starts; null where there is none. */
export function foundProgram({ execPath, release, exists }: Host = { execPath: process.execPath, release: os.release(), exists: fs.existsSync }): MacProgramFound | null {
  const name = `${path.basename(execPath)} Screen`;
  const file = path.join(path.dirname(path.dirname(execPath)), 'Helpers', `${name}.app`, 'Contents', 'MacOS', 'axiboard-screen');
  return Number.parseInt(release, 10) >= OLDEST_KERNEL && exists(file) ? { name, start: () => startProgram(file) } : null;
}

interface Question { answer: (answer: MacAnswer) => void; fail: (err: NotDone) => void; timer: NodeJS.Timeout }
interface Running { child: ProgramChild; asked: Map<number, Question>; last: number; greeted: Promise<unknown> }
interface MacProgramDeps {
  start: () => ProgramChild;
  /** What was unlocked has ended, and not by the app: the user stopped it in the menu bar, or the screen is locked. */
  stopped: () => void;
}

export class MacProgram {
  private readonly deps: MacProgramDeps;
  private running: Running | null = null;

  constructor(deps: MacProgramDeps) {
    this.deps = deps;
  }

  /** Throws when it is not done (whyOf), or not within this time: a program that does not answer is ended. */
  async ask(command: MacCommand, within = ANSWER_MS): Promise<MacAnswer> {
    const running = this.running ?? this.start();
    await running.greeted;
    return this.send(running, command, within);
  }

  /** Nothing may be looked at any more, even while it waits for the password. */
  stop(): void {
    if (this.running) this.send(this.running, { do: 'stop' }, ANSWER_MS).catch(() => { /* It has ended, and so has what it allowed. */ });
  }

  /** Ends it, and what was unlocked with it. */
  leave(): void {
    if (!this.running) return;
    this.running.child.kill();
    this.forget(this.running);
  }

  private start(): Running {
    const running: Running = { child: this.deps.start(), asked: new Map(), last: 0, greeted: Promise.resolve() };
    this.running = running;
    const { child } = running;
    const reader = new FrameReader();
    child.stdout.on('data', (piece) => { if (this.running === running) this.read(running, reader, piece); });
    // It has ended, as "exit" says.
    child.stdin.on('error', () => { /* Nothing to add. */ });
    for (const end of ['exit', 'error'] as const) child.on(end, () => { this.forget(running); });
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
      running.asked.set(id, { answer, fail, timer: setTimeout(() => { this.leave(); }, within) });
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
    if (fields.event === 'stopped') this.deps.stopped();
    const id = Number(fields.id);
    const question = running.asked.get(id);
    if (!question) return;
    running.asked.delete(id);
    clearTimeout(question.timer);
    if (fields.ok === true) question.answer({ fields, body });
    else question.fail(new NotDone(typeof fields.why === 'string' ? fields.why : 'failed'));
  }

  private forget(running: Running): void {
    if (this.running === running) this.running = null;
    for (const { fail, timer } of running.asked.values()) {
      clearTimeout(timer);
      fail(new NotDone('failed'));
    }
    running.asked.clear();
  }
}
