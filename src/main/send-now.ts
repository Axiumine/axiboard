// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A message of the user's own, sent to a session at once or not at all: only
// while it is open, idle, waits for no one and has no draft in its terminal,
// which it would join. Unlike a squad's wake (squad-delivery.ts) it does not
// wait for its moment, and takes the place of none that does.

import { terminalSend } from '../../shared/src/attachment-paste';
import type { SquadDelivery, SquadDeliveryOptions } from './squad-delivery';

/** 'left-there': it is in the prompt of the session, where it was not sent. */
export type SentNow = 'sent' | 'not-ready' | 'has-draft' | 'left-there' | 'failed';
type SendNowOptions = Pick<SquadDeliveryOptions, 'stateOf' | 'write' | 'confirmIdle' | 'sendPrompt' | 'newMessageId' | 'onSent'>;
export interface WithSendNow {
  sendNow(sessionId: string, text: string): Promise<SentNow>;
  canSendNow(sessionId: string): 'not-ready' | 'has-draft' | null;
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function withSendNow<D extends Pick<SquadDelivery, 'hasDraft' | 'onUserInput'>>(delivery: D, { stateOf, write, confirmIdle, sendPrompt, newMessageId, onSent }: SendNowOptions): D & WithSendNow {
  const isApi = (id: string): boolean => stateOf(id)?.channel === 'api';

  function canSendNow(id: string): 'not-ready' | 'has-draft' | null {
    const state = stateOf(id);
    if (!state?.live || state.exited || state.busy || state.attention) return 'not-ready';
    // OpenCode gets it through its service, which does not touch what is being typed.
    return !isApi(id) && delivery.hasDraft(id) ? 'has-draft' : null;
  }

  async function throughService(id: string, text: string): Promise<SentNow> {
    // Asking takes a moment: what the terminal says is read again after it.
    if (!(await confirmIdle(id)) || canSendNow(id)) return 'not-ready';
    return (await sendPrompt(id, text, newMessageId())) === 'sent' ? 'sent' : 'failed';
  }

  async function send(id: string, text: string): Promise<SentNow> {
    const why = canSendNow(id);
    if (why) return why;
    if (isApi(id)) return throughService(id, text);
    const { writes, enterAfterMs } = terminalSend(text, []);
    for (const data of writes) write(id, data);
    await pause(enterAfterMs);
    // A question that came in between is not answered with Enter: the text stays there, as a draft that the next message must not join.
    if (stateOf(id)?.attention) {
      delivery.onUserInput(id, text);
      return 'left-there';
    }
    write(id, '\r');
    return 'sent';
  }

  async function sendNow(id: string, text: string): Promise<SentNow> {
    const sent = await send(id, text);
    if (sent === 'sent') onSent?.(id);
    return sent;
  }

  // The delivery itself, not a copy: whoever holds it has one and the same.
  return Object.assign(delivery, { canSendNow, sendNow });
}
