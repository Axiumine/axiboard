// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat's bottom block: what the session is doing, then a field that grows,
// and Send. Send types the text into the session and presses Enter; Shift+Enter
// is a new line. While the session works and nothing is written Send is Stop
// (Escape). Disabled when the session is not running. Files can go with the
// message (useChatAttachments.ts).
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { AttachButton, AttachmentStrip } from './ChatAttachments';
import { getChatDraft, setChatDraft, subscribeChatDrafts } from './chat-drafts';
import { sendEscape, sendLine } from './send-line';
import type { ChatActivity } from './session-source';
import { StateStrip } from './StateStrip';
import { useChatAttachments } from './useChatAttachments';

const MAX_HEIGHT = 200;

/** The field is as tall as its text, up to a height. */
function useGrowingField(field: RefObject<HTMLTextAreaElement | null>, text: string): void {
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    // box-sizing is border-box: scrollHeight leaves the borders out, so they are added back.
    const wanted = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    el.style.height = `${Math.min(wanted, MAX_HEIGHT)}px`;
    // Scrolls only once the content is taller than the field can grow.
    el.style.overflowY = wanted > MAX_HEIGHT ? 'auto' : 'hidden';
  }, [field, text]);
}

function SendButton({ stop, disabled, onStop, onSend }: Readonly<{ stop: boolean; disabled: boolean; onStop: () => void; onSend: () => void }>) {
  return stop
    ? <button type="button" className="chat-send chat-stop" aria-label="Stop" title="Interrupt (Esc)" onClick={onStop}>Stop</button>
    : <button type="button" className="chat-send" aria-label="Send" disabled={disabled} onClick={onSend}>Send</button>;
}

/** Send: the text, and the paths of what is attached after it. It waits while one is still being saved. */
function useSubmit(sessionId: string, text: string, running: boolean, files: ReturnType<typeof useChatAttachments>) {
  const empty = !text.trim() && !files.items.length;
  const canSend = running && !empty && !files.saving;
  const submit = () => {
    if (!canSend) return;
    const line = text.replace(/\s+$/, '');
    setChatDraft(sessionId, '');
    if (files.on) files.clear();
    void sendLine(sessionId, line, ...files.paths);
  };
  return { empty, canSend, submit };
}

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
  const files = useChatAttachments(sessionId, running);
  useGrowingField(field, text);
  const { canSend, empty, submit } = useSubmit(sessionId, text, running, files);
  const stop = running && activity === 'busy' && empty;
  const interrupt = () => sendEscape(sessionId);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter while an input method composes (a candidate being picked) is not a send.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  return (
    <div className="chat-composer" {...files.drop.handlers}>
      <StateStrip activity={running ? activity : 'idle'} cli={cli} working={working} stopShown={stop} onStop={interrupt} onOpenTerminal={onOpenTerminal} />
      <AttachmentStrip items={files.items} error={files.error} onRemove={files.remove} />
      <div className="chat-composer-row">
        {files.on ? <AttachButton disabled={!running} onFiles={files.addFiles} /> : null}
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
          onPaste={files.onPaste}
        />
        <SendButton stop={stop} disabled={!canSend} onStop={interrupt} onSend={submit} />
      </div>
      {files.drop.dragging ? <div className="chat-drop-hint">Drop to attach</div> : null}
    </div>
  );
}
