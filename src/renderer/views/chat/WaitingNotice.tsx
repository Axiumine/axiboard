// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the Chat's box, when a message would take with it text of the prompt that was not sent: the text, and what to do.
import { useSyncExternalStore } from 'react';
import { getAsking, subscribeAsking } from './prompt-waiting';

export function WaitingNotice({ sessionId }: Readonly<{ sessionId: string }>) {
  const asked = useSyncExternalStore(subscribeAsking, () => getAsking(sessionId));
  if (!asked) return null;
  return (
    <div className="chat-held chat-waiting" role="alert">
      The prompt of this session holds text that was not sent:
      <pre className="chat-waiting-text">{asked.text}</pre>
      <button type="button" className="chat-link" onClick={() => asked.answer('both')}>
        Send both
      </button>
      {asked.canDrop ? (
        <button type="button" className="chat-link" title="The text that waits is taken out of the prompt first, and is not sent" onClick={() => asked.answer('only')}>
          Send only mine
        </button>
      ) : null}
      <button type="button" className="chat-link" onClick={() => asked.answer('no')}>
        Not now
      </button>
    </div>
  );
}
