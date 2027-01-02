// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The demo's computer in place of the connection, for the tests of the session map.
import { desktop, newDesktop } from '@/agents/testing/desktop';
import { ANSWERS } from '@/demo/answers';
import { DemoClient } from '@/demo/client';

// A stopped one answers no more: each test has its own.
let client: DemoClient | null = null;

export async function demoDesktop(): Promise<void> {
  newDesktop();
  const made = new DemoClient({ onStatus: () => {}, onEvent: () => {} });
  client = made;
  await made.start();
  desktop.methods = new Set(Object.keys(ANSWERS));
  desktop.answers = Object.fromEntries(Object.keys(ANSWERS).map((method) => [method, (params: unknown[]) => made.request(method as never, params)]));
  Object.assign(desktop.state, { notices: { attention: new Set(), ready: new Set() } });
}

export const stopDemo = (): void => client?.stop();
