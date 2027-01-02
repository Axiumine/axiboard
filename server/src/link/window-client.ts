// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine of a second window: the first window's, over its socket (window-wire.ts), once the person said yes to it
// there. The interface draws on it as on its own.
import { isList, isRecord } from '@axiboard/shared/is-record';
import net from 'node:net';
import type { Alert, Engine, Link, LinkEvent } from './link';
import { GIT_RUNNING, STOP_UPDATE, lineOf, readMessages, windowSocket } from './window-wire';

interface Hello {
  readonly methods: ReadonlySet<string>;
}

interface Waiting {
  readonly resolve: (answer: unknown) => void;
  readonly reject: (error: Error) => void;
}

type Message = Readonly<Record<string, unknown>>;

const isEvent = (name: unknown): name is LinkEvent['event'] => typeof name === 'string' && name !== '';

const textsOf = (value: unknown): string[] => (isList(value) ? value.filter((one): one is string => typeof one === 'string') : []);

const ENDED = 'The first window of Axiboard Server ended';

/** What the first window says on the way in: the code to say yes to, then its greeting or why not. */
function wayIn(asked: (code: string) => void) {
  const greeting = Promise.withResolvers<Hello>();
  let heard = false;
  return {
    hello: greeting.promise,
    /** The first window said something: it is there. */
    heard: (): boolean => heard,
    /** Answers whether the message was one of the way in. */
    take: ({ code, refused, hello }: Message): boolean => {
      heard = true;
      if (typeof code === 'string') asked(code);
      else if (typeof refused === 'string') greeting.reject(new Error(refused));
      else if (isRecord(hello)) greeting.resolve({ methods: new Set(textsOf(hello['methods'])) });
      else return false;
      return true;
    },
    end: (): void => greeting.reject(new Error(ENDED)),
  };
}

/** What the socket says, to whoever waits for it. */
function wireOf(socket: net.Socket, asked: (code: string) => void) {
  const waiting = new Map<unknown, Waiting>();
  const events = new Set<(event: LinkEvent) => void>();
  const alerts = new Set<(alert: Alert) => void>();
  const ends = new Set<() => void>();
  const entry = wayIn(asked);
  const settle = ({ id, ok, error }: Message): void => {
    const call = waiting.get(id);
    waiting.delete(id);
    if (typeof error === 'string') call?.reject(new Error(error));
    else call?.resolve(ok);
  };
  const tell = ({ event, args }: Message): void => {
    if (!isEvent(event) || !isList(args)) return;
    // One view that fails does not keep the event from the others.
    for (const listener of events) queueMicrotask(() => listener({ event, args }));
  };
  readMessages(socket, (message) => {
    const { id, alert } = message;
    if (entry.take(message)) return;
    if (id !== undefined) settle(message);
    else if (isRecord(alert)) for (const listener of alerts) listener({ title: String(alert['title']), body: String(alert['body']) });
    else tell(message);
  });
  // 'close' follows.
  socket.on('error', () => undefined);
  socket.on('close', () => {
    entry.end();
    for (const call of waiting.values()) call.reject(new Error(ENDED));
    waiting.clear();
    for (const listener of ends) listener();
  });
  return { waiting, events, alerts, ends, entry };
}

const adding =
  <T>(listeners: Set<T>) =>
  (listener: T): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

type Wire = ReturnType<typeof wireOf>;

function linkOf(socket: net.Socket, { waiting, events }: Wire, methods: ReadonlySet<string>): Link {
  let asked = 0;
  // The answer is what the first window says it is: the overload gives it the type the caller expects.
  function call(kind: 'request' | 'computer', method: string, params: readonly unknown[]): Promise<never>;
  function call(kind: 'request' | 'computer', method: string, params: readonly unknown[]): Promise<unknown> {
    if (socket.destroyed) return Promise.reject(new Error(ENDED));
    const { promise, resolve, reject } = Promise.withResolvers();
    asked += 1;
    waiting.set(asked, { resolve, reject });
    socket.write(lineOf({ id: asked, kind, method, params }));
    return promise;
  }
  return {
    request: (method, ...params) => call('request', method, params),
    computer: (method, ...params) => call('computer', method, params),
    onEvent: adding(events),
    has: (method) => methods.has(method),
    second: true,
    gitRunning: () => call('computer', GIT_RUNNING, []),
    stopUpdate: () => call('computer', STOP_UPDATE, []),
  };
}

/**
 * `asked` is given the code the person says yes to in the first window. Rejects with what to tell the user when there is
 * no first window, or it does not let this one in.
 */
export async function attachWindow(dataDir: string, version: string, asked: (code: string) => void): Promise<Engine> {
  const socket = net.connect(windowSocket(dataDir));
  const wire = wireOf(socket, asked);
  socket.write(lineOf({ attach: version }));
  const hello = await wire.entry.hello.catch((error: unknown) => {
    socket.destroy();
    if (wire.entry.heard()) throw error;
    throw new Error(`No Axiboard Server runs on the data folder ${dataDir}. Start one first, with no argument.`, { cause: error });
  });
  const closed = new Promise<void>((resolve) => {
    socket.once('close', () => resolve());
  });
  return {
    link: linkOf(socket, wire, hello.methods),
    version,
    dataDir,
    onAlert: adding(wire.alerts),
    onEnd: (listener) => {
      wire.ends.add(listener);
    },
    stop: () => {
      // Leaving is no end of the first window.
      wire.ends.clear();
      socket.end();
      return closed;
    },
  };
}
