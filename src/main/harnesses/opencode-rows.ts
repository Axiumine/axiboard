// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What harnesses/opencode.ts makes of the rows it reads.

import { messageWindowsOf, messageWindowColumns } from '../message-windows';
import { iso, messageData, partsOf, type MessageData, type Part } from './opencode-viewer';
import type { MessageRow, SessionV2Row } from './opencode-types';
import { isList } from '../../common/unknown-values';

/** Message rows as toViewerEntries takes them: parts stored as rows first, then the inline content. */
function withParts(rows: MessageRow[], parts: Map<string, Part[]>) {
  return rows.map((r) => {
    const data = messageData(r.data);
    const extra = parts.get(r.id);
    if (extra?.length) data.content = [...extra, ...(isList(data.content) ? data.content : [])];
    return { id: r.id, type: r.type, seq: r.seq, time_created: r.time_created, data };
  });
}

function assistantText(data: MessageData): string {
  return partsOf(data)
    .filter((p) => p && p.type === 'text' && typeof p.text === 'string' && p.text)
    .map((p) => p?.text)
    .join('\n');
}

/** What a user's or an answer's message says, '' when it says nothing. */
function textOf({ type, data }: ReturnType<typeof withParts>[number]): string {
  if (type !== 'user') return assistantText(data);
  return typeof data.text === 'string' ? data.text.trim() : '';
}

// OpenCode's stand-in title for a session it has not named yet. Newer versions
// leave the column empty; older rows and imports still carry the string.
const PLACEHOLDER_TITLE_RE = /^(New|Child) session - \d{4}-\d{2}-\d{2}T/;

function realTitle(title: unknown): string | null {
  const text = typeof title === 'string' ? title.trim() : '';
  return text && !PLACEHOLDER_TITLE_RE.test(text) ? text : null;
}

/** A session and its messages as a cached row, or null for one with no user message. */
function sessionRowOf(s: SessionV2Row, messages: ReturnType<typeof withParts>, { folder, projectPath, runtime }: { folder: string; projectPath: string; runtime: string }) {
  let summary = '';
  let messageCount = 0;
  let lastAt: number | null = null;
  const textParts: string[] = [];
  for (const m of messages) {
    const text = textOf(m);
    if (!text) continue;
    messageCount++;
    lastAt = m.time_created;
    if (!summary && m.type === 'user') summary = text.slice(0, 120);
    textParts.push(text);
  }
  if (!summary) return null;

  return {
    sessionId: s.id,
    folder,
    projectPath,
    runtime,
    sessionFile: null,
    summary,
    firstPrompt: summary,
    created: iso(s.time_created),
    modified: iso(lastAt ?? s.time_updated),
    // The invalidation key: session-cache compares it to listSessionStamps.
    fileMtime: iso(s.time_updated),
    messageCount,
    textContent: textParts.join('\n'),
    ...messageWindowColumns(messageWindowsOf(textParts)),
    slug: null,
    customTitle: null,
    aiTitle: realTitle(s.title),
  };
}

export { sessionRowOf, withParts };
