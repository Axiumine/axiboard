// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process of the hands on Linux and Windows, seen from the app. It is one of
// its own because a key that a program pressed stays pressed when the program
// dies: when the app does, that process lets go (hand-server.ts); when that
// process does, the app starts another that lets go in its place.

import { isRecord } from '../../common/unknown-values';
import type { Point } from '../screen/coordinates';
import type { HandAct } from './acts';
import { linesOf, type Answer, type Asked, type FromHands } from './hand-server';
import type { Hands, Permit } from './hands';
import type { Held, Lent, Target } from './native';
import { MOST_MS, type Done, type On } from './performer';
import { CANCELLED, Refusal } from '../session-control-messages';

/** What this uses of Node's ChildProcess. */
export interface HandChild {
  stdin: { write: (text: string) => unknown; end: () => unknown; on: (event: 'error', listener: () => void) => unknown };
  stdout: { setEncoding: (encoding: 'utf8') => unknown; on: (event: 'data', listener: (chunk: string) => void) => unknown };
  /** 'close' comes after the last of what it said. */
  on: { (event: 'close', listener: (code: number | null) => void): unknown; (event: 'error', listener: () => void): unknown };
  kill: (signal: 'SIGKILL') => unknown;
}

interface HandProcessDeps {
  /** Starts it. It ends with 0 when it let go of all. */
  start: () => HandChild;
  /** A point of the screen in its pixels. */
  toPixels: (at: Point) => Point;
  /** Somebody is at the mouse or the keyboard. */
  touched: () => void;
}

interface Question {
  answer: (answer: Answer) => void;
  fail: (err: Error) => void;
  timer: NodeJS.Timeout;
  isAct: boolean;
}
type IsOne = (question: Question) => boolean;
interface Running {
  child: HandChild;
  asked: Map<number, Question>;
  /** The keys it has lent to letters. */
  lent: readonly Lent[];
  /** All it holds down, where it says so. */
  held: readonly Held[];
  /** The one being pressed. */
  key: string | null;
  isGone: boolean;
  /** Set once it was told to end: it lets go by itself, unless it takes longer than this without a word that it waits for the system. */
  ending?: NodeJS.Timeout;
  /** It is there to let go in the place of another: nobody does in its own. */
  isLast: boolean;
}

export const ANSWER_MS = 5000;
/** What comes after an act waits until all it did has come through. */
const AFTER_ACT_MS = 2 * ANSWER_MS;
const ACT_MS = MOST_MS + AFTER_ACT_MS;
const GONE = 'What moves the mouse here has ended';

/** Nothing else ends one that hangs in a call of the system's. */
const end = ({ child }: Pick<Running, 'child'>): void => {
  child.kill('SIGKILL');
};
const isMessage = (message: unknown): message is FromHands => isRecord(message) && (typeof message.id === 'number' || typeof message.event === 'string');

export class HandProcess implements Hands {
  private readonly deps: HandProcessDeps;
  private running: Running | null = null;
  private last = 0;

  constructor(deps: HandProcessDeps) {
    this.deps = deps;
  }

  async begin(permit: Permit): Promise<void> {
    await this.ask({ do: 'begin', permit });
  }

  end(): void {
    const { running } = this;
    if (!running) return;
    this.running = null;
    running.child.stdin.end();
    running.ending = setTimeout(() => {
      end(running);
    }, ANSWER_MS);
    // An act ends too, and it still says how far it came.
    this.failAll(running, new Refusal(CANCELLED), ({ isAct }) => !isAct);
  }

  async under(at: Point): Promise<Target | null> {
    return this.targetOf(await this.ask({ do: 'under', at: this.deps.toPixels(at) }));
  }

  async front(): Promise<Target | null> {
    return this.targetOf(await this.ask({ do: 'front' }));
  }

  async raise(window: string): Promise<void> {
    await this.ask({ do: 'raise', window });
  }

  async act(act: HandAct, on: On): Promise<Done> {
    const running = this.start();
    running.key = act.act === 'keys' ? act.keys.key : null;
    const answer = await this.ask({ do: 'act', act: this.inPixels(act), on }, ACT_MS);
    running.key = null;
    return 'done' in answer ? answer.done : { done: false, why: 'failed', did: null };
  }

  async clipboardCount(): Promise<number | null> {
    const answer = await this.ask({ do: 'copies' });
    return 'copies' in answer ? answer.copies : null;
  }

  stop(): void {
    if (this.running)
      this.ask({ do: 'stop' }, AFTER_ACT_MS).catch(() => {
        /* It ended, so it does nothing. */
      });
  }

  private targetOf(answer: Answer): Target | null {
    return 'target' in answer ? answer.target : null;
  }

  private inPixels(act: HandAct): HandAct {
    const { toPixels } = this.deps;
    if (act.act === 'drag') return { ...act, from: toPixels(act.from), to: toPixels(act.to) };
    return 'at' in act ? { ...act, at: toPixels(act.at) } : act;
  }

  private async ask(asked: Asked, most = ANSWER_MS): Promise<Answer> {
    const running = this.start();
    // What is not only a look waits for the act before it.
    const isWaiting = (asked.do === 'begin' || asked.do === 'raise') && [...running.asked.values()].some(({ isAct }) => isAct);
    const within = isWaiting ? ACT_MS : most;
    this.last += 1;
    const id = this.last;
    const answer = await new Promise<Answer>((resolve, fail) => {
      // One that does not answer may hold something down: it ends, and another lets go.
      const timer = setTimeout(() => {
        end(running);
      }, within);
      running.asked.set(id, { answer: resolve, fail, timer, isAct: asked.do === 'act' });
      running.child.stdin.write(`${JSON.stringify({ id, ...asked })}\n`);
    });
    if ('error' in answer) throw new Error(answer.error);
    return answer;
  }

  private start(): Running {
    this.running ??= this.follow(false);
    return this.running;
  }

  private follow(isLast: boolean): Running {
    const child = this.deps.start();
    const running: Running = { child, asked: new Map(), lent: [], held: [], key: null, isGone: false, isLast };
    child.stdout.setEncoding('utf8');
    child.stdout.on(
      'data',
      linesOf((line) => {
        this.hear(running, JSON.parse(line));
      }),
    );
    // Writing to one that is gone is no error of its own: that it is gone is told by its end.
    child.stdin.on('error', () => {});
    child.on('error', () => {
      this.gone(running, null);
    });
    child.on('close', (code) => {
      this.gone(running, code);
    });
    return running;
  }

  private hear(running: Running, message: unknown): void {
    if (!isMessage(message)) return;
    if ('event' in message) {
      this.hearOf(running, message);
      return;
    }
    const question = running.asked.get(message.id);
    running.asked.delete(message.id);
    clearTimeout(question?.timer);
    question?.answer(message);
  }

  private hearOf(running: Running, message: Extract<FromHands, { event: string }>): void {
    switch (message.event) {
      case 'lends':
        running.lent = message.lent;
        break;
      case 'holds':
        running.held = message.held;
        break;
      case 'waits':
        clearTimeout(running.ending);
        break;
      case 'touched':
        if (running === this.running) this.deps.touched();
    }
  }

  /** One that was told to end, and did by itself, let go of all. After any other end what it had down is still down. */
  private gone(running: Running, code: number | null): void {
    if (running.isGone) return;
    running.isGone = true;
    clearTimeout(running.ending);
    if (this.running === running) this.running = null;
    if (running.ending) for (const { answer, isAct } of running.asked.values()) if (isAct) answer({ id: 0, done: { done: false, why: 'stopped', did: null } });
    this.failAll(running, new Error(GONE));
    if (running.isLast || (running.ending && code === 0)) return;
    const last = this.follow(true);
    last.child.stdin.write(`${JSON.stringify({ id: 0, do: 'let-go', key: running.key, lent: running.lent, held: running.held })}\n`);
    last.child.stdin.end();
    last.ending = setTimeout(() => {
      end(last);
    }, ANSWER_MS);
  }

  private failAll(running: Running, why: Error, which: IsOne = () => true): void {
    for (const [id, question] of running.asked) {
      if (!which(question)) continue;
      running.asked.delete(id);
      clearTimeout(question.timer);
      question.fail(why);
    }
  }
}
