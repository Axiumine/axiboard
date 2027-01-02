// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language servers for one window of the terminal. The window's handlers ask which window calls: one of Axiboard
// Server says it by a number of its own, far below those of the paired devices (src/main/lsp/headless.ts). A window that
// ends closes the servers it opened, as the desktop's closed window does.
import { isRecord } from '@axiboard/shared/is-record';
import { SERVER_OWNERS } from '../../../src/main/lsp/headless';
import type { Desktop } from './desktop.cjs';

const CHANNELS: ReadonlySet<string> = new Set(['lsp-open', 'lsp-send', 'lsp-close', 'lsp-restart']);

let last = SERVER_OWNERS;

interface LspDoors {
  readonly getHandler: Desktop['getHandler'];
  /** The window ended. */
  readonly close: () => void;
}

export function lspDoors(getHandler: Desktop['getHandler']): LspDoors {
  const owner = --last;
  const opened = new Set<string>();
  let ended = false;
  const shut = (sessionId: string): void => {
    const handler = getHandler('lsp-close');
    if (handler) handler.fn({ owner }, sessionId);
  };
  /** A server that answers after its window ended is closed at once. */
  const noted = (answer: unknown): unknown => {
    const sessionId = isRecord(answer) ? answer['sessionId'] : undefined;
    if (typeof sessionId !== 'string') return answer;
    if (ended) shut(sessionId);
    else opened.add(sessionId);
    return answer;
  };
  return {
    getHandler: (channel) => {
      const handler = getHandler(channel);
      if (!handler || !CHANNELS.has(channel)) return handler;
      return {
        kind: handler.kind,
        fn: (event, ...args) => {
          const answer = handler.fn(Object.assign(event, { owner }), ...args);
          return channel === 'lsp-open' ? Promise.resolve(answer).then(noted) : answer;
        },
      };
    },
    close: () => {
      ended = true;
      for (const sessionId of opened) shut(sessionId);
      opened.clear();
    },
  };
}
