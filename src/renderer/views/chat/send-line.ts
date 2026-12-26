// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Types a line into a session, the way the command palette does (`send()` in
// views/commands/controller.ts): the text, then Enter a moment later.
//
// An OpenCode session on the API channel is reached through its terminal like
// any other here: the user is the one typing. Only the squad's wake line goes
// through OpenCode's service (src/main/squad-delivery.ts), and the renderer has
// no IPC for that path.

import { terminalSend } from '../../../../shared/src/attachment-paste';

/**
 * Type `text` into the session, paste the paths of the files that go with it,
 * the way the phone does, and press Enter. Resolves once Enter is sent.
 */
export function sendLine(sessionId: string, text: string, ...paths: string[]): Promise<void> {
  const { writes, enterAfterMs } = terminalSend(text, paths);
  for (const data of writes) window.api.sendInput(sessionId, data);
  return new Promise<void>((resolve) => {
    window.setTimeout(() => {
      window.api.sendInput(sessionId, '\r');
      resolve();
    }, enterAfterMs);
  });
}

/** Press Escape in the session: stops what the agent is doing. */
export function sendEscape(sessionId: string): void {
  window.api.sendInput(sessionId, '\u001b');
}
