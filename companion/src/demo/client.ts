// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Params, RemoteMethod, Result } from '@axiboard/shared/remote/contract';
import type { DesktopEvent } from '@axiboard/shared/remote/events';

import type { ConnectionStatus, RequestOptions } from '@/remote/client';
import { ANSWERS } from './answers';
import type { DemoContext } from './types';
import { createWorld, DEMO_APP_VERSION } from './world';

type DemoOptions = {
  onStatus?: (status: ConnectionStatus) => void;
  onEvent?: (event: DesktopEvent, args: any[]) => void;
};

/** What a computer sends is a copy: a screen cannot change the sample data by changing an answer. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null));

const HELLO = {
  v: 1,
  appVersion: DEMO_APP_VERSION,
  desktop: 'Demo computer',
  device: { id: 'demo', name: 'This phone' },
  methods: Object.keys(ANSWERS),
};

/**
 * RemoteClient's stand-in for the demo (demo.ts): the same calls and events, answered
 * from sample data in memory. It opens no socket, and what is done in it lasts until it is stopped.
 */
export class DemoClient {
  status: ConnectionStatus = { state: 'connecting' };
  private stopped = false;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly context: DemoContext;

  constructor(private readonly options: DemoOptions = {}) {
    this.context = {
      world: createWorld(Date.now()),
      emit: (event, ...args) => this.later(0, () => this.options.onEvent?.(event, copy(args))),
      later: (ms, run) => this.later(ms, run),
    };
  }

  private later(ms: number, run: () => void) {
    if (this.stopped) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }

  private setStatus(status: ConnectionStatus) {
    this.status = status;
    this.options.onStatus?.(status);
  }

  async start(): Promise<void> {
    if (this.stopped) return;
    this.setStatus({ state: 'online', address: 'demo', hello: HELLO });
  }

  request<M extends RemoteMethod>(method: M, params?: Params<M>, options?: RequestOptions): Promise<Result<M>>;
  request<T>(method: RemoteMethod, params?: readonly unknown[], options?: RequestOptions): Promise<T>;
  async request(method: RemoteMethod, params: readonly unknown[] = []): Promise<unknown> {
    const answer = ANSWERS[method];
    if (this.stopped || !answer) throw new Error('Not available in the demo');
    return copy(answer(this.context, copy([...params])));
  }

  /** Nothing to connect again. */
  restart() {}

  stop() {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.setStatus({ state: 'closed' });
  }
}
