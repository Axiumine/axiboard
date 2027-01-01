// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The way out: the screen is given back first, however the program ends, then the engine stops in order.
import { messageOf } from './hooks';

export const SIGNALS = ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGQUIT'] as const;
/** A terminal that does not take its screen back in this long is left. */
export const RESTORE_MS = 2000;
/** An engine that does not stop in this long is left. */
export const STOP_MS = 10_000;

export interface ProcessLike {
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  exit: (code: number) => void;
  readonly stderr: { write: (text: string) => unknown };
}

export interface Parts {
  /** Takes the interface down and gives the terminal back; resolves when the terminal is back. */
  restore: () => void | Promise<void>;
  /** Stops the engine; does nothing before there is one. */
  stop: () => Promise<void>;
  /** An error after the start: the program goes on, as the desktop app does, and says it. */
  report: ((error: unknown) => void) | null;
  /** The last step, with the screen given back and the engine stopped; answers the exit code. A restart puts its own here. */
  last: (code: number) => number;
}

export interface Lifecycle {
  readonly parts: Parts;
  readonly shutdown: (code: number) => Promise<void>;
  /** Hears the signals and the errors. Called before the engine adds its own, so that it runs first. */
  readonly listen: () => void;
}

const late = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms).unref();
  });

const asAsked = (code: number): number => code;

async function givenBack(parts: Parts): Promise<void> {
  try {
    await parts.restore();
  } catch {
    // A terminal that is gone (SIGHUP) cannot be given back: there is nothing to say and nowhere to say it.
  }
}

export function createLifecycle(proc: ProcessLike, stopMs = STOP_MS): Lifecycle {
  const parts: Parts = { restore: () => undefined, stop: () => Promise.resolve(), report: null, last: asAsked };
  let leaving: Promise<void> | null = null;
  let restoring: Promise<void> | null = null;
  // It starts at once: the 'exit' of the process waits for nothing.
  const restore = (): Promise<void> => (restoring ??= givenBack(parts));
  const leave = async (code: number): Promise<void> => {
    await Promise.race([restore(), late(RESTORE_MS)]);
    try {
      await Promise.race([parts.stop(), late(stopMs)]);
    } catch (error) {
      proc.stderr.write(`The engine did not stop in order: ${messageOf(error)}\n`);
    }
    proc.exit(parts.last(code));
  };
  const shutdown = (code: number): Promise<void> => (leaving ??= leave(code));
  const failed = (error: unknown): void => {
    if (parts.report) {
      parts.report(error);
      return;
    }
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    void restore().then(() => {
      proc.stderr.write(`${text}\n`);
      return shutdown(1);
    });
  };
  return {
    parts,
    shutdown,
    listen: () => {
      for (const signal of SIGNALS)
        proc.on(signal, () => {
          // Who sends a signal wants the program gone, not started again.
          parts.last = asAsked;
          void shutdown(0);
        });
      proc.on('uncaughtException', failed);
      proc.on('unhandledRejection', failed);
      // The last word, whatever ends the process.
      proc.on('exit', () => void restore());
    },
  };
}
