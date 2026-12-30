// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A program that is over, as herdr-core keeps it. Each run asks the core to keep its terminal (rm: false,
// hc-engine.ts), so that a program that ends before it is attached still has what it wrote; Axiboard takes the
// terminal away itself once it has the end.

import { messageOf } from '../common/unknown-values';
import type { ExitInfoIn } from './hc-answers';
import type { ListResult } from './hc-core';
import type { HcLog, HcPty, PtyEngine } from './hc-pty';

/** How long a program that ended before anyone watched it stays a session: a view that opens for it finds what it wrote. */
const LAST_WORDS_MS = 1000;
/** The lines of history read above the screen, as a pick-up asks. */
const HISTORY = 1000;

/** What terminal.get says of a program: whether it is over, and how it ended. */
type Ending = ExitInfoIn & { state?: string };

/** Show what the program wrote, as the core kept it. */
async function showText(pty: HcPty): Promise<void> {
  const { text } = await pty._engine._call<{ text?: string }>('terminal.read', { terminal: pty.address, lines: HISTORY }, { wait: false });
  if (!text) return;
  pty._emitData(`${text.replace(/\r?\n/g, '\r\n')}\r\n`);
  await new Promise<void>((resolve) => setTimeout(resolve, LAST_WORDS_MS));
}

/**
 * The attach of a terminal was refused as its program is over: it ends as it did. What it wrote, when nothing of it
 * was ever shown, is read from the core first. False when the core cannot say how it ended.
 */
export async function endAsInCore(pty: HcPty): Promise<boolean> {
  try {
    const ending = await pty._engine._call<Ending>('terminal.get', { terminal: pty.address }, { wait: false });
    if (ending.state !== 'finished') return false;
    if (!pty._shown) await showText(pty);
    pty._starting = false;
    pty._finish({ ...ending, reason: ending.reason || 'exited' });
    return true;
  } catch {
    return false;
  }
}

/** What the take-away needs of the engine. */
interface Kept {
  call: PtyEngine['_call'];
  /** The label of the engine's terminals. */
  app: string;
  /** The terminals the engine holds: their end is still to be read. */
  live: ReadonlyMap<string | undefined, unknown>;
  log: HcLog;
}

/** Take away the terminals whose programs ended with nobody there to hear it: the core keeps them until told. */
export async function removeEnded({ call, app, live, log }: Kept): Promise<void> {
  try {
    const { terminals } = await call<ListResult>('terminal.list', { labels: { app }, all: true });
    for (const { address, state } of terminals || []) {
      if (state === 'finished' && !live.has(address)) await call('terminal.rm', { terminal: address });
    }
  } catch (err) {
    log.warn?.(`[hc] could not take away the terminals that have ended: ${messageOf(err)}`);
  }
}
