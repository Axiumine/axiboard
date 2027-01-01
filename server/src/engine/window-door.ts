// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who comes in as a second window: only one the person says yes to, in the first window, or a program with a shell in a
// session could open one and answer what waits for the person. Until the yes it gets a code and nothing else, and its
// greeting alone is read.
import { isRecord } from '@axiboard/shared/is-record';
import { randomInt } from 'node:crypto';
import type net from 'node:net';
import { lineOf, type AskListener } from '../link/window-wire';

/**
 * How long one that connects has to greet, how long a question waits for its answer, and how long the next one waits
 * after a window that was not let in.
 */
export interface Waits {
  readonly greet: number;
  readonly lapse: number;
  readonly calm: number;
}

export const WAITS: Waits = { greet: 5000, lapse: 60_000, calm: 30_000 };

/** The longest greeting that is read. */
const GREETING_MOST = 200;

/** With no letter or digit that reads as another. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const codeOf = (): string => Array.from({ length: 4 }, () => CODE_LETTERS.charAt(randomInt(CODE_LETTERS.length))).join('');

const REFUSED = 'Not let in: the answer in the first window was no.';
const LAPSED = 'Not let in: nobody said yes in the first window in time.';
const GONE = 'Gone before it was answered.';
const NOT_READY = 'The first window is not ready to ask you yet. Try again in a moment.';

interface DoorDeps {
  readonly version: string;
  /** Who puts the question to the person, or null while the first window cannot. */
  readonly asker: () => AskListener | null;
  readonly waits: Waits;
}

/** One question at a time, and none for a while after a window that was not let in. */
interface Turn {
  asking: boolean;
  calmUntil: number;
}

interface Asking {
  readonly turn: Turn;
  readonly waits: Waits;
  readonly listener: AskListener;
  readonly letIn: () => void;
}

function refuse(socket: net.Socket, reason: string): void {
  if (!socket.destroyed) socket.end(lineOf({ refused: reason }), () => socket.destroy());
}

/** Asks the person about one window. It ends once: with a yes, a no, the time gone or the window gone. */
function ask(socket: net.Socket, { turn, waits, listener, letIn }: Asking): void {
  let over = false;
  let withdraw: () => void = () => undefined;
  const end = (refusal: string | null): void => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    socket.off('close', left);
    withdraw();
    turn.asking = false;
    if (refusal === null) {
      letIn();
      return;
    }
    turn.calmUntil = Date.now() + waits.calm;
    refuse(socket, refusal);
  };
  const left = (): void => end(GONE);
  const timer = setTimeout(() => end(LAPSED), waits.lapse);
  timer.unref();
  turn.asking = true;
  socket.on('close', left);
  const code = codeOf();
  socket.write(lineOf({ code }));
  withdraw = listener({ code, answer: (yes) => end(yes ? null : REFUSED) });
}

/** The version a greeting names, or null for a line that is none. */
function versionIn(line: string): string | null {
  try {
    const said: unknown = JSON.parse(line);
    return isRecord(said) && typeof said['attach'] === 'string' ? said['attach'] : null;
  } catch {
    return null;
  }
}

/** Reads the greeting and nothing after it: a window that says more, or too much, is gone. Answers how to stop. */
function hearGreeting(socket: net.Socket, greeted: (version: string) => void): () => void {
  let read = '';
  let done = false;
  const hear = (chunk: string): void => {
    read += chunk;
    const end = read.indexOf('\n');
    if (done || read.length > GREETING_MOST) {
      socket.destroy();
      return;
    }
    if (end < 0) return;
    done = true;
    const version = end === read.length - 1 ? versionIn(read) : null;
    if (version === null) socket.destroy();
    else greeted(version);
  };
  socket.setEncoding('utf8');
  socket.on('data', hear);
  return () => {
    socket.off('data', hear);
  };
}

/** Why the person is not even asked about a window, or null. */
function turnedAway({ version }: DoorDeps, theirs: string, { asking, calmUntil }: Turn): string | null {
  if (theirs !== version) return `The Axiboard Server that runs is version ${version}, and this one is ${theirs}. Close it first.`;
  if (asking) return 'Another window already asks to be let in. If it is not one you started, refuse it in the first window; then try again.';
  const wait = calmUntil - Date.now();
  return wait > 0 ? `A window was just not let in. Try again in ${Math.ceil(wait / 1000)} s.` : null;
}

/** Answers how to receive a connection: `letIn` is called once the person said yes to it, and never else. */
export function createDoor(deps: DoorDeps): (socket: net.Socket, letIn: () => void) => void {
  const turn: Turn = { asking: false, calmUntil: 0 };
  return (socket, letIn) => {
    // One that never greets does not stay: many of them would take the program's memory.
    const mute = setTimeout(() => socket.destroy(), deps.waits.greet);
    mute.unref();
    socket.on('close', () => clearTimeout(mute));
    const stop = hearGreeting(socket, (theirs) => {
      clearTimeout(mute);
      const away = turnedAway(deps, theirs, turn);
      const listener = deps.asker();
      const enter = (): void => {
        stop();
        letIn();
      };
      if (away !== null) refuse(socket, away);
      else if (listener) ask(socket, { turn, waits: deps.waits, listener, letIn: enter });
      else refuse(socket, NOT_READY);
    });
  };
}

/** Who puts the question to the person: the interface of the first window, once it is drawn. */
export function createAsker() {
  let asker: AskListener | null = null;
  return {
    current: (): AskListener | null => asker,
    listen: (listener: AskListener): (() => void) => {
      asker = listener;
      return () => {
        asker = null;
      };
    },
  };
}
