// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a Generative UI does when the user acts on it (a button, a submitted form).
// OpenUI hands the app an action event; this turns it into one of two things the app
// already knows: a message for the agent that wrote the UI, or a link opened in the
// system browser. No dependency on OpenUI here, so a view can use it without loading
// the renderer's chunk. What is sent is in shared/src/genui-actions.ts, which the
// terminal interface uses too.
import { actionToMessage, actionUrl as addressOf } from '../../../shared/src/genui-actions';
import type { GenUiActionEvent } from '../../../shared/src/genui-actions';

/** The address of an `open_url` action, only when it is http or https. */
const actionUrl = (event: GenUiActionEvent): string | null => addressOf(event, (text) => new URL(text));

export interface GenUiActionHandlers {
  /** A `continue_conversation`, already as the text for the agent. */
  onSend?: ((text: string) => void) | undefined;
  /** An http(s) link: the system browser (the app's `window.api.openExternal`). */
  openExternal?: (url: string) => unknown;
}

/** Do what an action asks; anything else is ignored with a warning. */
export function handleGenUiAction(event: GenUiActionEvent, handlers: GenUiActionHandlers): void {
  try {
    if (event.type === 'continue_conversation') {
      const text = actionToMessage(event);
      if (text !== null) handlers.onSend?.(text);
      return;
    }
    if (event.type === 'open_url') {
      const url = actionUrl(event);
      if (url) void handlers.openExternal?.(url);
      else console.warn('[genui] open_url ignored: not an http(s) address');
      return;
    }
    console.warn(`[genui] action "${event.type}" ignored`);
  } catch (err) {
    console.warn('[genui] action failed', err);
  }
}

export { actionToMessage, actionUrl };
export type { GenUiActionEvent };
