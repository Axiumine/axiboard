// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process that reads the windows, seen from the app. It is a process of its
// own because the system's library may end the one it runs in; it starts at the
// first question and is closed after a while without any. When it cannot say
// which windows there are, that is an error: never an empty screen.

import { isList, isObject, isRecord } from '../../common/unknown-values';
import type { RawWindow } from './window-reader';
import type { FromWindowServer } from './window-server';

export const ANSWER_MS = 3000;
export const IDLE_MS = 60_000;

/** What this uses of Electron's UtilityProcess. */
export interface ListerChild {
  postMessage: (message: { id: number }) => void;
  on: {
    (event: 'message', listener: (message: unknown) => void): unknown;
    (event: 'exit', listener: () => void): unknown;
  };
  kill: () => boolean;
}

interface Question {
  answer: (windows: RawWindow[]) => void;
  fail: (err: Error) => void;
}

interface Running {
  child: ListerChild;
  asked: Map<number, Question>;
  timer?: NodeJS.Timeout;
}

const UNREAD = 'The windows on the screen could not be read';

const isText = (value: unknown): boolean => typeof value === 'string';
const isWindow = (value: unknown): value is RawWindow => isRecord(value) && isText(value.id) && isText(value.app) && isText(value.title) && isObject(value.area);
const isAnswer = (message: unknown): message is FromWindowServer => isRecord(message) && typeof message.id === 'number' && (isText(message.error) || (isList(message.windows) && message.windows.every(isWindow)));

export class WindowLister {
  private readonly deps: { fork: () => ListerChild };
  private running: Running | null = null;
  private last = 0;

  constructor(deps: { fork: () => ListerChild }) {
    this.deps = deps;
  }

  /** The windows on the screen now, from the front to the back. */
  list(): Promise<RawWindow[]> {
    const running = this.running ?? this.start();
    this.running = running;
    this.last += 1;
    const id = this.last;
    return new Promise((answer, fail) => {
      running.asked.set(id, { answer, fail });
      this.wait(running);
      running.child.postMessage({ id });
    });
  }

  stop(): void {
    if (this.running) this.leave(this.running);
  }

  private start(): Running {
    const running: Running = { child: this.deps.fork(), asked: new Map() };
    // One that was left says nothing more to anyone.
    running.child.on('message', (message) => {
      if (this.running === running && isAnswer(message)) this.hear(running, message);
    });
    running.child.on('exit', () => {
      this.forget(running);
    });
    return running;
  }

  private hear(running: Running, message: FromWindowServer): void {
    const question = running.asked.get(message.id);
    running.asked.delete(message.id);
    this.wait(running);
    if ('error' in message) question?.fail(new Error(message.error));
    else question?.answer(message.windows);
  }

  /** The time it has: to answer, or with nothing to do. */
  private wait(running: Running): void {
    clearTimeout(running.timer);
    running.timer = setTimeout(
      () => {
        this.leave(running);
      },
      running.asked.size ? ANSWER_MS : IDLE_MS,
    );
  }

  private leave(running: Running): void {
    this.forget(running);
    running.child.kill();
  }

  private forget(running: Running): void {
    clearTimeout(running.timer);
    if (this.running === running) this.running = null;
    for (const { fail } of running.asked.values()) fail(new Error(UNREAD));
    running.asked.clear();
  }
}
