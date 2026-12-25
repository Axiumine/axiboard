// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the process of the hands does (src/workers/screen-hands.ts): one act at a
// time, asked for in lines of JSON on its input. Once it was told what it may do
// it says when somebody is at the mouse or the keyboard. When its input ends the
// app is gone, whatever ended it: what is down is let go, and it ends too.

import { isRecord, messageOf } from '../../common/unknown-values';
import type { Point } from '../screen/coordinates';
import type { HandAct } from './acts';
import type { Permit } from './hands';
import type { NativeHands, Target } from './native';
import { Performer, type Done, type On } from './performer';

/** What the app asks. 'let-go': of what hands that are gone may have left down. */
export type Asked =
  | { do: 'begin'; permit: Permit }
  | { do: 'under'; at: Point }
  | { do: 'front' }
  | { do: 'raise'; window: string }
  | { do: 'act'; act: HandAct; on: On }
  | { do: 'stop' }
  | { do: 'let-go'; key: string | null };

export type Answer = { id: number; error: string } | { id: number; target: Target | null } | { id: number; done: Done } | { id: number };
export type FromHands = Answer | { event: 'touched' } | { event: 'ready'; lends: readonly number[] };

export const WATCH_MS = 10;
/** It says so once in this time, however much the mouse moves. */
const TELL_MS = 100;

interface ServerDeps {
  /** Opened at the first question, so that what is wrong with the system's library is an answer. */
  open: () => NativeHands;
  ours: readonly number[];
  say: (message: FromHands) => void;
  pause: (ms: number) => Promise<void>;
}

interface Opened { native: NativeHands; performer: Performer }

const isAsked = (message: unknown): message is Asked & { id: number } => isRecord(message) && typeof message.id === 'number' && typeof message.do === 'string';

export class HandServer {
  private readonly deps: ServerDeps;
  private hands: Opened | null = null;
  /** The acts that were asked for and are not over: a stop is for all of them, also for one that waits for its turn. */
  private readonly acts = new Set<AbortController>();
  private watch: NodeJS.Timeout | undefined;
  private toldAt = Number.NEGATIVE_INFINITY;
  private turn: Promise<void> = Promise.resolve();

  constructor(deps: ServerDeps) {
    this.deps = deps;
  }

  hear(line: string): void {
    const message: unknown = JSON.parse(line);
    if (!isAsked(message)) throw new Error(`Not a question: ${Object.keys(isRecord(message) ? message : {}).join(', ')}`);
    // It ends what is being done, so it does not wait for it.
    if (message.do === 'stop') this.stop();
    const ending = new AbortController();
    if (message.do === 'act') this.acts.add(ending);
    this.turn = this.turn.then(async () => {
      this.deps.say(await this.answer(message, ending.signal));
      this.acts.delete(ending);
    });
  }

  /** The app is gone, or closes: nothing stays down. */
  async end(): Promise<void> {
    this.stop();
    await this.turn;
    // After its turn: it may only have been about to begin.
    clearInterval(this.watch);
    this.hands?.native.letGoOfAll();
  }

  private stop(): void {
    for (const ending of this.acts) ending.abort();
  }

  private async answer(message: Asked & { id: number }, ending: AbortSignal): Promise<Answer> {
    const { id } = message;
    try { return { id, ...await this.do(message, this.opened(), ending) }; } catch (err) { return { id, error: messageOf(err) }; }
  }

  private async do(asked: Asked, { native, performer }: Opened, ending: AbortSignal): Promise<object> {
    switch (asked.do) {
      case 'begin':
        performer.allow(asked.permit);
        this.follow(native);
        return {};
      case 'under': return { target: native.under(asked.at) };
      case 'front': return { target: native.front() };
      case 'raise': native.raise(asked.window); return {};
      case 'act': return { done: await performer.perform(asked.act, asked.on, ending) };
      case 'stop': return {};
      case 'let-go':
        if (asked.key) native.key(asked.key, false);
        native.letGoOfAll();
        return {};
    }
  }

  private opened(): Opened {
    if (this.hands) return this.hands;
    const native = this.deps.open();
    this.hands = { native, performer: new Performer({ native, pause: this.deps.pause, ours: this.deps.ours, touched: () => { this.tell(); } }) };
    this.deps.say({ event: 'ready', lends: native.lends });
    return this.hands;
  }

  /** While there is an act, that looks for it, and says it in its answer. */
  private follow(native: NativeHands): void {
    clearInterval(this.watch);
    // What came before nobody asked for.
    native.touches();
    this.watch = setInterval(() => { if (!this.acts.size && native.touches() > 0) this.tell(); }, WATCH_MS);
  }

  private tell(): void {
    if (performance.now() < this.toldAt + TELL_MS) return;
    this.toldAt = performance.now();
    this.deps.say({ event: 'touched' });
  }
}

/** The lines of what comes, however it is cut. */
export function linesOf(hear: (line: string) => void): (chunk: string) => void {
  let kept = '';
  return (chunk) => {
    const all = kept + chunk;
    const end = all.lastIndexOf('\n') + 1;
    kept = all.slice(end);
    for (const line of all.slice(0, end).split('\n')) if (line) hear(line);
  };
}
