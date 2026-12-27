// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A codex rollout rewritten as the records the JSONL viewer renders (codex.ts).

import { isList, isObject } from '../../common/unknown-values';
import { partText } from '../activity/events';
import { contentKinds, userText } from './codex-rollout';
import type { RolloutEntry, RolloutPayload } from './codex-rollout';

/** A block of a message, in the Claude transcript format the viewer renders. */
interface ViewerBlock {
  type: string;
  text?: string;
  thinking?: string;
  id?: unknown;
  name?: unknown;
  input?: unknown;
  tool_use_id?: unknown;
  content?: string;
}

interface ViewerMessage {
  role: string;
  content: ViewerBlock[];
  id?: string;
}

/** A rollout record rewritten for the JSONL viewer. */
interface ViewerEntry {
  type: string;
  timestamp: string | undefined;
  message: ViewerMessage;
  isApiErrorMessage?: boolean;
  isCompactSummary?: boolean;
  isAuthorKnown?: boolean;
}

/** The records made so far. */
interface View {
  out: ViewerEntry[];
  /** The last answer, when it is the last item of its turn so far. */
  lastAnswer: ViewerEntry | null;
}

/** Text out of codex's {type, text} content arrays, which vary by record. A part of a type nobody knows yet is left out. */
function partsText(parts: unknown): string {
  if (typeof parts === 'string') return parts;
  if (!isList(parts)) return '';
  return parts.map(partText).join('');
}

/** Is this answer the summary of a compaction? Codex writes it as one, and then at the end of the compaction's message. */
function isSummary(text: string, compacted: RolloutPayload): boolean {
  return !!text.trim() && typeof compacted.message === 'string' && compacted.message.endsWith(text);
}

/** An event: it ends a turn, and may say the error that ended it. */
function takeEvent(view: View, p: RolloutPayload, timestamp: string | undefined): void {
  if (p.type === 'task_started' || p.type === 'task_complete') view.lastAnswer = null;
  const text = p.type === 'task_complete' ? p.error?.message : null;
  if (typeof text === 'string' && text.trim()) {
    view.out.push({ type: 'assistant', timestamp, message: { role: 'assistant', content: [{ type: 'text', text }] }, isApiErrorMessage: true });
  }
}

function takeMessage(view: View, p: RolloutPayload, timestamp: string | undefined): void {
  const role = p.role;
  if (role !== 'user' && role !== 'assistant') return;
  const text = role === 'user' ? userText(p, partsText) : partsText(p.content);
  if (!text) return;
  const message: ViewerMessage = { role, content: [{ type: 'text', text }] };
  if (typeof p.id === 'string' && p.id) message.id = p.id;
  const item = { type: role, timestamp, message, ...(contentKinds(p) && { isAuthorKnown: true }) };
  view.out.push(item);
  if (role === 'assistant') view.lastAnswer = item;
}

// Usually empty: the real chain of thought is in encrypted_content, which
// only the API can read. Rendered when a plain summary is present.
function reasoningItem(p: RolloutPayload, timestamp: string | undefined): ViewerEntry | null {
  const text = partsText(p.summary);
  if (!text) return null;
  return { type: 'assistant', timestamp, message: { role: 'assistant', content: [{ type: 'thinking', thinking: text }] } };
}

// The viewer pairs a result to its call through this id.
const callId = (p: RolloutPayload): unknown => p.call_id || p.id || null;

function toolCallItem(p: RolloutPayload, timestamp: string | undefined): ViewerEntry {
  return {
    type: 'assistant',
    timestamp,
    message: {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: callId(p),
          name: p.name || 'tool',
          input: p.input ?? p.arguments ?? '',
        },
      ],
    },
  };
}

function toolResultItem(p: RolloutPayload, timestamp: string | undefined): ViewerEntry {
  return {
    type: 'user',
    timestamp,
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: callId(p),
          content: partsText(p.output),
        },
      ],
    },
  };
}

/** The record of a response item that is no message; null for one the viewer does not show. */
function itemOf(p: RolloutPayload, timestamp: string | undefined): ViewerEntry | null {
  switch (p.type) {
    case 'reasoning':
      return reasoningItem(p, timestamp);
    case 'custom_tool_call':
    case 'function_call':
      return toolCallItem(p, timestamp);
    case 'custom_tool_call_output':
    case 'function_call_output':
      return toolResultItem(p, timestamp);
    default:
      return null;
  }
}

function takeResponse(view: View, p: RolloutPayload, timestamp: string | undefined): void {
  view.lastAnswer = null;
  if (p.type === 'message') {
    takeMessage(view, p, timestamp);
    return;
  }
  const item = itemOf(p, timestamp);
  if (item) view.out.push(item);
}

function takeEntry(view: View, entry: RolloutEntry, p: RolloutPayload): void {
  if (entry.type === 'compacted') {
    if (view.lastAnswer && isSummary(String(view.lastAnswer.message.content[0]?.text), p)) view.lastAnswer.isCompactSummary = true;
  } else if (entry.type === 'event_msg') {
    takeEvent(view, p, entry.timestamp);
  } else if (entry.type === 'response_item') {
    takeResponse(view, p, entry.timestamp);
  }
}

/**
 * A rollout rewritten as the records the JSONL viewer renders.
 *
 * The viewer speaks Claude's transcript format, so rather than teaching it a
 * second one, codex's records are mapped onto it: a tool call becomes a
 * tool_use block, its output a tool_result keyed by the same call id, and a
 * reasoning summary a thinking block.
 *
 * Developer-role messages and what codex wrote in the user's place are dropped
 * for the same reason readSessionFile drops them — they are the CLI talking to
 * the model, not conversation. An error that ended a turn is only in an event.
 *
 * The viewers do not use two fields, which are for lastMessages
 * (session-control.js): `isAuthorKnown`, when the message says who wrote it,
 * and an answer's `isCompactSummary`.
 */
export function toViewerEntries(entries: unknown[] | null | undefined): ViewerEntry[] {
  const view: View = { out: [], lastAnswer: null };
  for (const entry of (entries || []).filter((item): item is RolloutEntry => isObject(item))) {
    if (entry.payload) takeEntry(view, entry, entry.payload);
  }
  return view.out;
}
