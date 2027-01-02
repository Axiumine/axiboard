// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

// A picked command typed into its session.
import { holdsChat } from '../chat/chat-insert';
import { askInDialog, mayMessage } from '../chat/prompt-waiting';
import { catalogApi } from './palette-catalog';

const ENTER_AFTER_MS = 80;

/** Types `text` into a session; with `run`, presses Enter a moment later. `inWindow`: the palette has a window of its own. */
export function sendCommand(inWindow: boolean, sessionId: string, text: string, run: boolean): void {
  const type = (): void => {
    catalogApi().sendInput(sessionId, text);
    if (run) window.setTimeout(() => catalogApi().sendInput(sessionId, '\r'), ENTER_AFTER_MS);
  };
  // A Chat hides the prompt, and a window of its own has neither: what waits there unsent, which Enter would send, is
  // shown first, over the Chat's box or, from that window, in a dialog.
  if (run && (inWindow || holdsChat(sessionId)))
    void mayMessage(sessionId, inWindow ? askInDialog : undefined).then((may) => {
      if (may) type();
    });
  else type();
}
