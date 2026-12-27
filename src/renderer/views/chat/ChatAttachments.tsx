// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The attachments of the Chat's composer on screen: the «+» button that chooses
// files, and above the field what is attached, each with its name and Remove.
import { useRef } from 'react';
import type { MouseEvent } from 'react';
import type { ChatAttachment } from './chat-drafts';

export function AttachButton({ disabled, onFiles }: Readonly<{ disabled: boolean; onFiles: (files: File[]) => void }>) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="chat-attach" aria-label="Attach files" title="Attach files" disabled={disabled} onClick={() => input.current?.click()}>
        +
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []));
          // The same file can be chosen again after Remove.
          event.target.value = '';
        }}
      />
    </>
  );
}

/** The button leaves with its attachment: the focus goes to the box, not to the page. */
function focusField(event: MouseEvent<HTMLButtonElement>): void {
  event.currentTarget.closest('.chat-composer')?.querySelector<HTMLTextAreaElement>('.chat-field')?.focus();
}

export function AttachmentStrip({ items, error, onRemove }: Readonly<{ items: readonly ChatAttachment[]; error: string; onRemove: (id: string) => void }>) {
  if (!items.length && !error) return null;
  return (
    <div className="chat-attachments">
      {items.map((item) => (
        <div key={item.id} className="chat-attachment" title={item.path}>
          {item.preview ? <img src={item.preview} alt="" /> : null}
          <span className="chat-attachment-name">{item.name}</span>
          {item.path ? null : <span className="chat-attachment-saving">Saving…</span>}
          <button
            type="button"
            aria-label={`Remove ${item.name}`}
            onClick={(event) => {
              focusField(event);
              onRemove(item.id);
            }}
          >
            Remove
          </button>
        </div>
      ))}
      {error ? (
        <div className="chat-attachment-error" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
