// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';

import type { DemoWorld } from './world';

/** What an answer works with: the sample data of this demo, and the events a computer would send. */
export type DemoContext = {
  world: DemoWorld;
  emit: (event: DesktopEvent, ...args: unknown[]) => void;
  /** Later, unless the demo was left meanwhile. */
  later: (ms: number, run: () => void) => void;
};

export type Answer = (context: DemoContext, params: any[]) => unknown;

/** The methods the demo answers: its hello lists these, so the app hides what is not here. */
export type Answers = Partial<Record<RemoteMethod, Answer>>;
