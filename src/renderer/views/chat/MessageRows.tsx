// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of messages: what the user wrote, what the assistant wrote, a slash
// command, the summary a compaction left, a notice, and the time between them.
import { createContext, useContext, useState } from 'react';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { AskReturn } from '../agent-profiles/AskReturn';
import { ChatMarkdown } from './ChatMarkdown';
import { CopyButton } from './CopyButton';
import { foldAttributes, useFold } from './fold';
import { ImageTiles } from './ImageTiles';

type Of<K extends ChatItem['kind']> = Extract<ChatItem, { kind: K }>;

/** What the user wrote: a bubble on the right, its images above the text. */
export function UserBubble({ item }: Readonly<{ item: Of<'user'> }>) {
  return (
    <div className="chat-row chat-user" data-prompt={item.id}>
      <div className="chat-bubble">
        {item.images ? <ImageTiles images={item.images} /> : null}
        {item.text ? <div className="chat-user-text">{item.text}</div> : null}
      </div>
      {item.text ? <CopyButton text={item.text} /> : null}
    </div>
  );
}

/** The last reply of the session, once it is done: a session born from Ask offers under it to insert it back. */
export const LastReplyContext = createContext<string | null>(null);

/** What the assistant wrote: no bubble, the whole width, as markdown. */
export function AssistantMessage({ item, sessionId }: Readonly<{ item: Of<'assistant'>; sessionId: string | null }>) {
  const isLastReply = useContext(LastReplyContext) === item.id;
  return (
    <div className="chat-row chat-assistant">
      {item.images ? <ImageTiles images={item.images} /> : null}
      {item.text ? <ChatMarkdown text={item.text} sessionId={sessionId} /> : null}
      {item.text ? <CopyButton text={item.text} /> : null}
      {isLastReply && sessionId ? <AskReturn sessionId={sessionId} copies={false} /> : null}
    </div>
  );
}

/** A slash command as a centered chip, its output under it. */
export function CommandChip({ item }: Readonly<{ item: Of<'command'> }>) {
  return (
    <div className="chat-row chat-command" data-prompt={item.id}>
      <span className="chat-chip">{item.text}</span>
      {item.output ? <pre className="chat-command-output">{item.output}</pre> : null}
    </div>
  );
}

const SUMMARY_PREAMBLE = /^This session is being continued from a previous conversation[^\n]*\n+/;

/** A compaction summary without the sentence that only says it is one. */
export function summaryBody(text: string): string {
  return (
    text
      .replace(SUMMARY_PREAMBLE, '')
      .replace(/^Summary:\s*\n/, '')
      .trim() || text
  );
}

/** The summary a compaction left: a small card, folded to its first lines; More shows all of it. */
export function CompactSummary({ item, sessionId }: Readonly<{ item: Of<'compact'>; sessionId: string | null }>) {
  const [open, setOpen] = useState(false);
  const body = summaryBody(item.text);
  return (
    <div className="chat-row chat-summary">
      <div className="chat-summary-title">Conversation compacted</div>
      {open ? <ChatMarkdown text={body} sessionId={sessionId} small /> : <div className="chat-summary-text">{body}</div>}
      <div className="chat-summary-actions">
        <button type="button" className="chat-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Less' : 'More'}
        </button>
        <CopyButton text={item.text} />
      </div>
    </div>
  );
}

/** A notice (a background task's news, a side question) as one line; with a detail, it opens to it. */
export function NoticeLine({ item, sessionId }: Readonly<{ item: Of<'notice'>; sessionId: string | null }>) {
  const [open, toggle] = useFold(item.id);
  if (!item.detail)
    return (
      <div className="chat-row chat-notice">
        <span className="chat-notice-line">{item.text}</span>
      </div>
    );
  return (
    <div className="chat-row chat-notice" {...foldAttributes(item.id, open)}>
      <button type="button" className="chat-notice-line" aria-expanded={open} title={item.text} onClick={toggle}>
        {item.text}
      </button>
      {open ? (
        <div className="chat-notice-detail" data-find-content={item.id}>
          <ChatMarkdown text={item.detail} sessionId={sessionId} small />
          <CopyButton text={item.detail} />
        </div>
      ) : null}
    </div>
  );
}

/** "Today, 09:12" between messages. */
export function TimeSeparator({ label }: Readonly<{ label: string }>) {
  return (
    <div className="chat-time" role="separator">
      {label}
    </div>
  );
}
