// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat's bottom block: what the session is doing, then a field that grows,
// and Send. Send types the text into the session and presses Enter; Shift+Enter
// is a new line. While the session works and nothing is written Send is Stop
// (Escape). Disabled when the session is not running.
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import { getChatDraft, setChatDraft, subscribeChatDrafts } from './chat-drafts';
import { sendEscape, sendLine } from './send-line';
import type { ChatActivity } from './session-source';
import { StateStrip } from './StateStrip';

const MAX_HEIGHT = 200;

export function ChatComposer({ sessionId, cli, running, activity, working, onOpenTerminal }: {
  sessionId: string;
  /** The CLI's name: "Claude", "Codex" or "OpenCode". */
  cli: string;
  running: boolean;
  activity: ChatActivity;
  working?: string;
  onOpenTerminal: () => void;
}) {
  // The draft stays with the session until it is sent, whatever the view does meanwhile (chat-drafts.ts).
  const text = useSyncExternalStore(subscribeChatDrafts, () => getChatDraft(sessionId));
  const field = useRef<HTMLTextAreaElement>(null);
  const empty = !text.trim();
  const stop = running && activity === 'busy' && empty;

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    // box-sizing is border-box: scrollHeight leaves the borders out, so they are added back.
    const wanted = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    el.style.height = `${Math.min(wanted, MAX_HEIGHT)}px`;
    // Scrolls only once the content is taller than the field can grow.
    el.style.overflowY = wanted > MAX_HEIGHT ? 'auto' : 'hidden';
  }, [text]);

  const submit = () => {
    if (!running || empty) return;
    const line = text.replace(/\s+$/, '');
    setChatDraft(sessionId, '');
    void sendLine(sessionId, line);
  };
  const interrupt = () => sendEscape(sessionId);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter while an input method composes (a candidate being picked) is not a send.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  return (
    <div className="chat-composer">
      <StateStrip activity={running ? activity : 'idle'} cli={cli} working={working} stopShown={stop} onStop={interrupt} onOpenTerminal={onOpenTerminal} />
      <div className="chat-composer-row">
        <textarea
          ref={field}
          className="chat-field"
          rows={1}
          value={text}
          disabled={!running}
          placeholder={running ? `Message ${cli}…` : `${cli} is not running`}
          aria-label={`Message ${cli}`}
          onChange={(event) => setChatDraft(sessionId, event.target.value)}
          onKeyDown={onKeyDown}
        />
        {stop ? (
          <button type="button" className="chat-send chat-stop" aria-label="Stop" title="Interrupt (Esc)" onClick={interrupt}>Stop</button>
        ) : (
          <button type="button" className="chat-send" aria-label="Send" disabled={!running || empty} onClick={submit}>Send</button>
        )}
      </div>
    </div>
  );
}
