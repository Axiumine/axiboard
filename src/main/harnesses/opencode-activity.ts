// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What OpenCode's terminal says of what its sessions do (opencode.ts).

import { decodeField, statusFields } from './status-record';
import type { TitleState } from './types';

const asText = (value: unknown): string => String(value);

// --- Activity signalling ---
//
// OpenCode's terminal title says nothing about activity: it is "OpenCode", or
// "OC | <session title>" (cut at 40 characters), and never animates. What it
// does send is OSC 7501, a "program status" record per pending session plus a
// root record summing them up:
//
//   ESC ] 7501 ; state=working:id=ses_…:app=opencode:title=<base64> ESC \
//
// state is idle | working | blocked | clear, kind (when blocked) permission or
// question, and title / msg are base64 UTF-8. `clear` drops a session's record
// when it stops being pending, and the root's when the TUI quits. The TUI's
// tabs share a folder's sessions, so the root record can be about another
// session: only a session's own records say what it does (main.js).

const TITLE_RE = /^OC \| (.+)$/;

/** The title never says busy or idle, so it never decides the state. */
export function parseTitleState(): TitleState | null {
  return null;
}

/** The session title from "OC | <title>", for the lists before the session is indexed. */
export function titleFromTerminal(title: unknown): string | null {
  const m = TITLE_RE.exec(asText(title || '').trim());
  return m?.[1]?.trim() ?? null; // the title was trimmed: (.+) ends in a non-blank, so it is never empty
}

/**
 * OpenCode's system notifications are off unless the user turns them on, and
 * then say "Permission needs input", "Input needs response", or that the
 * session is done (or why it failed).
 */
export function classifyNotification(message: unknown): string | null {
  const text = asText(message || '').trim();
  if (!text) return null;
  if (/needs (input|response)/i.test(text)) return 'attention';
  return 'idle';
}

const STATUS_STATES: Record<string, 'busy' | 'attention' | 'idle' | undefined> = { working: 'busy', blocked: 'attention', idle: 'idle', clear: 'idle' };

/** What is said of a blocked session whose record has no message. */
const waitingFor = (kind: string | null): string => (kind === 'question' ? 'Input needs response' : 'Permission needs input');

/**
 * One OSC 7501 payload (what follows "7501;") as { state, id, kind, title,
 * message }, with state already in Axiboard's terms: 'busy', 'attention'
 * or 'idle'. Null for the TUI's capability query ('?'), for another program's
 * records and for anything unreadable. `id` is null on the root record.
 */
export function parseStatusReport(payload: unknown) {
  const fields = statusFields(payload);
  const state = STATUS_STATES[fields.state ?? ''];
  if (!state) return null;
  if (fields.app && fields.app !== 'opencode') return null;
  const kind = fields.kind || null;
  // The message comes last in a record, and a long one can be cut off with it.
  const fallback = state === 'attention' ? waitingFor(kind) : null;
  return {
    state,
    id: fields.id || null,
    kind,
    title: decodeField(fields.title),
    message: decodeField(fields.msg) || fallback,
  };
}
