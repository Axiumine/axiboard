// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The servers asked of the IDE bridge and not answered yet (ide-bridge-client.ts).
import type { FromBridge } from './ide-bridge-incoming';

interface Waiting {
  resolve(port: number): void;
  reject(err: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

export function createOpenings(timeoutMs: number) {
  const opening = new Map<number, Waiting>();

  return {
    /** The bridge's answer to one of them. */
    answered(message: Extract<FromBridge, { t: 'opened' | 'failed' }>): void {
      const waiting = opening.get(message.rid);
      if (!waiting) return;
      opening.delete(message.rid);
      clearTimeout(waiting.timer);
      if (message.t === 'opened') waiting.resolve(message.port);
      else waiting.reject(new Error(message.error));
    },

    failAll(reason: string): void {
      for (const [rid, waiting] of opening) {
        clearTimeout(waiting.timer);
        waiting.reject(new Error(reason));
        opening.delete(rid);
      }
    },

    /** Waits for the port of the request `rid`, which `ask` sends; it says whether it could. */
    wait(rid: number, ask: () => boolean): Promise<number> {
      return new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => {
          opening.delete(rid);
          reject(new Error('The IDE bridge did not answer'));
        }, timeoutMs);
        opening.set(rid, { resolve, reject, timer });
        if (!ask()) {
          clearTimeout(timer);
          opening.delete(rid);
          reject(new Error('The IDE bridge is not connected'));
        }
      });
    },
  };
}

export type Openings = ReturnType<typeof createOpenings>;
