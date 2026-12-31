// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat composer's field: as tall as its text, with the commands that
// complete what is typed above it. Enter sends; Shift+Enter is a new line.
import { useLayoutEffect, useRef } from 'react';
import type { ClipboardEvent, KeyboardEvent, RefObject } from 'react';
import { setChatDraft } from './chat-drafts';
import { takeChatFocus } from './chat-focus';
import { chatFieldOf } from '../listening/dictation-target';
import { CommandSuggestions, SUGGESTIONS_ID, suggestionId } from './CommandSuggestions';
import { useCommandSuggestions } from './useCommandSuggestions';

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

type ComposerFieldProps = Readonly<{
  sessionId: string;
  cli: string;
  running: boolean;
  text: string;
  onSubmit: () => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
}>;

export function ComposerField({ sessionId, cli, running, text, onSubmit, onPaste }: ComposerFieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  useGrowingField(field, text);
  // An Insert that brought this chat on screen wants the focus here (chat-insert.ts).
  useLayoutEffect(() => {
    if (field.current) chatFieldOf(sessionId, field.current);
    if (takeChatFocus(sessionId)) field.current?.focus();
  }, [sessionId]);
  const commands = useCommandSuggestions(sessionId, text, running);
  const open = commands.items.length > 0;
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (commands.onKeyDown(event)) return;
    // Enter while an input method composes (a candidate being picked) is not a send.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onSubmit();
  };
  return (
    <>
      <CommandSuggestions items={commands.items} active={commands.active} onPick={commands.pick} />
      <textarea
        ref={field}
        className="chat-field"
        rows={1}
        value={text}
        disabled={!running}
        placeholder={running ? `Message ${cli}…` : `${cli} is not running`}
        aria-label={`Message ${cli}`}
        aria-autocomplete={commands.on ? 'list' : undefined}
        aria-controls={open ? SUGGESTIONS_ID : undefined}
        aria-activedescendant={open ? suggestionId(commands.active) : undefined}
        onChange={(event) => setChatDraft(sessionId, event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={commands.onFocus}
        onBlur={commands.onBlur}
        onPaste={onPaste}
      />
    </>
  );
}
