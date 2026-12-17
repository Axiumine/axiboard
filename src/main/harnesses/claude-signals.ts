// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Claude Code says of itself through its terminal: the title, its notifications and its status records.
//
// Busy or idle comes from two signals: the mark in front of the title, and the progress report (OSC 9;4), which every
// harness shares (wire-session-pty.ts). Since 2.1.352 a terminal that says it reads status records (OSC 7501), as
// herdr-core does, gets titles without a mark, and the records tell what the user is asked for.

import { decodeField, statusFields } from './status-record';
import type { StatusReport } from '../cli-state';

const textOf = (said: unknown): string => (typeof said === 'string' ? said : '');

// Claude marks a working session by prefixing its terminal title with a spinner
// frame, and an idle one with U+2733. Versions through 2.1.227 used braille;
// 2.1.228+ use the four rotating half-circle glyphs U+25D0-U+25D3.
const SPINNER_MIN = 0x2800, SPINNER_MAX = 0x28FF;
const HALF_CIRCLE_MIN = 0x25D0, HALF_CIRCLE_MAX = 0x25D3;
const IDLE_MARK = '\u2733'; // ✳

/** What an OSC 0 title says about the session: 'busy', 'idle', or nothing. */
export function parseTitleState(title: unknown): 'busy' | 'idle' | null {
  const first = textOf(title).charAt(0);
  if (!first) return null;
  const code = first.charCodeAt(0);
  if ((code >= SPINNER_MIN && code <= SPINNER_MAX) ||
      (code >= HALF_CIRCLE_MIN && code <= HALF_CIRCLE_MAX)) return 'busy';
  if (first === IDLE_MARK) return 'idle';
  return null;
}

/**
 * The session's title in a terminal title: Claude puts its topic for the
 * session after the status mark ("✳ Fix the login form"). null while it is
 * still the program's name.
 */
export function titleFromTerminal(title: unknown): string | null {
  const text = textOf(title);
  const rest = (parseTitleState(text) ? text.slice(1) : text).trim();
  if (!rest || /^claude( code)?$/i.test(rest)) return null;
  return rest;
}

// "Claude Code · <the session's title>: <text>", since 2.1.351. The text is Claude's last message, or its question, or
// "Claude needs your permission: Bash": words of the conversation, so only Claude's own phrase is read in it.
const TITLED_NOTICE = 'Claude Code · ';
const ASKS_IN_TITLED = /^Claude (?:Code )?(?:needs your|wants to enter) /;

/** The text of a titled notice: after the session's title, when it is known, else after the first colon. */
function textInTitled(notice: string, title: unknown): string {
  const rest = notice.slice(TITLED_NOTICE.length);
  const known = `${textOf(title)}: `;
  return rest.startsWith(known) ? rest.slice(known.length) : rest.split(': ').slice(1).join(': ');
}

/**
 * What an OSC 9 notification means.
 *
 * 'attention' — the session is blocked on the user
 * 'idle'      — the turn finished and a response is waiting to be read
 */
export function classifyNotification(message: unknown, title?: unknown): 'attention' | 'idle' | null {
  const text = textOf(message);
  if (text.startsWith(TITLED_NOTICE)) return ASKS_IN_TITLED.test(textInTitled(text, title)) ? 'attention' : 'idle';
  // "Claude Code needs your attention", "…needs your approval for the plan",
  // "Claude needs your permission to use {tool}", "…wants to enter plan mode"
  if (/attention|approval|permission|needs your|wants to enter/i.test(text)) return 'attention';
  // "Claude is waiting for your input" — a delayed idle notification
  if (/waiting for your input/i.test(text)) return 'idle';
  return null;
}

const STATES = new Set(['idle', 'working', 'done', 'blocked', 'error', 'clear']);

/**
 * One status record: whether Claude waits for the user (a permission, a question, the trust of a folder), and what for.
 * It is not read for busy or idle: "working" lasts while a background command runs after the turn, and the progress
 * report says it exactly. Null for the records with an id, which are of those commands, and for another program's.
 */
export function parseStatusReport(payload: unknown): StatusReport | null {
  const { state = '', app = 'claude-code', id, msg } = statusFields(payload);
  if (!STATES.has(state) || app !== 'claude-code' || id) return null;
  const message = decodeField(msg);
  return { state: state === 'blocked' ? 'attention' : 'other', own: true, ...(message ? { message } : {}) };
}

/** Claude's own record has no id. */
export function statusId(): null {
  return null;
}
