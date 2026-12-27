// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

import { ConnectionError } from '@/remote/client';
import type { DesktopEvent } from '@axiboard/shared/remote/events';

// The connection to a computer (store/connection.ts) for the tests of the Overview, in its place:
//
//   jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
//
// `computer` says what the computer answers and what it was asked; `reset` is for beforeEach.

type Answer = (...params: any[]) => unknown;
type Asked = { method: string; params: readonly unknown[]; timeoutMs: number | undefined };

const online = (methods: readonly string[]) => ({ state: 'online' as const, hello: { methods } });

type State = {
  status: { state: 'online'; hello: { methods: readonly string[] } } | { state: 'connecting' };
  live: Record<string, unknown>;
  notices: { ready: Set<string>; attention: Set<string> };
  refreshLive: () => Promise<void>;
};

const start = (): State => ({ status: online([]), live: {}, notices: { ready: new Set(), attention: new Set() }, refreshLive: async () => {} });

export const useConnection = create<State>(start);

const eventListeners = new Set<(event: DesktopEvent, args: any[]) => void>();
const computerListeners = new Set<() => void>();

const heard = <T>(listeners: Set<T>, listener: T) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const onDesktopEvent = (listener: (event: DesktopEvent, args: any[]) => void) => heard(eventListeners, listener);
export const onComputerChange = (listener: () => void) => heard(computerListeners, listener);

export const hasCapability = (status: State['status'], method: string): boolean => status.state === 'online' && status.hello.methods.includes(method);
export const useCapability = (method: string): boolean => useConnection((state) => hasCapability(state.status, method));

let answers: Record<string, Answer> = {};

export const computer = {
  asked: [] as Asked[],
  /** The parameters of each call of a method, in the order they came. */
  callsOf: (method: string): (readonly unknown[])[] => computer.asked.filter((one) => one.method === method).map(({ params }) => params),
  /** What it answers from now on, besides what it did; one that throws is a refusal. */
  answers: (more: Record<string, Answer>): void => {
    answers = { ...answers, ...more };
  },
  /** Connected, to a computer that offers these methods. */
  offers: (...methods: string[]): void => useConnection.setState({ status: online(methods) }),
  lost: (): void => useConnection.setState({ status: { state: 'connecting' } }),
  tells: (event: DesktopEvent, ...args: unknown[]): void => {
    for (const listener of [...eventListeners]) listener(event, args);
  },
  /** Another computer is in use. */
  changes: (): void => {
    for (const listener of [...computerListeners]) listener();
  },
  /** What is registered once, as the app starts, stays: its modules do not start again. */
  reset: (): void => {
    computer.asked = [];
    answers = {};
    useConnection.setState(start());
  },
};

export async function request(method: string, params: readonly unknown[] = [], options?: { timeoutMs?: number }): Promise<unknown> {
  computer.asked.push({ method, params, timeoutMs: options?.timeoutMs });
  if (useConnection.getState().status.state !== 'online') throw new ConnectionError('The computer is not connected');
  const answer = answers[method];
  if (!answer) throw new Error(`Not available remotely: ${method}`);
  return answer(...params);
}
