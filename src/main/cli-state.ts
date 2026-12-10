// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How what a CLI reports moves a live session's busy and attention flags.
//
// One place for every source: the terminal title (OSC 0/2), progress reports
// (OSC 9;4) and status records (OpenCode's OSC 7501). Each returns whether
// something changed, or the events to send, and main.js sends them.

/** The flags of a live session that what a CLI reports moves. */
export interface CliStateSession {
  _cliBusy?: boolean;
  _oscIdle?: boolean;
  _needsAttention?: boolean;
  _statusAttention?: boolean;
}

/** A status record: what a CLI reports of its own state. */
export interface StatusReport {
  state?: 'busy' | 'attention' | 'idle' | string;
  message?: string;
  id?: string;
}

/** An event to send for a session: [channel, ...args]. */
export type StatusEvent = [string, ...unknown[]];

/** The CLI started working. Clears a pending attention: the user answered. */
export function markBusy(session: CliStateSession): boolean {
  if (session._cliBusy) return false;
  session._cliBusy = true;
  session._oscIdle = false;
  session._needsAttention = false;
  return true;
}

/** The CLI stopped working. Only a busy session can go idle. */
export function markIdle(session: CliStateSession): boolean {
  if (!session._cliBusy) return false;
  session._cliBusy = false;
  session._oscIdle = true;
  return true;
}

/**
 * A status record ({ state: 'busy' | 'attention' | 'idle', message }) applied
 * to a session, as [channel, ...args] events still to be addressed to it.
 * A record is repeated whenever anything else in the CLI changes, so the
 * attention it raises is latched: one notification per block. A blocked CLI
 * is not working, so attention also ends the busy state, as a blocked title does.
 */
export function applyStatusReport(session: CliStateSession, report: StatusReport): StatusEvent[] {
  const events: StatusEvent[] = [];
  if (report.state === 'attention') {
    if (!session._statusAttention) {
      session._statusAttention = true;
      session._needsAttention = true;
      events.push(['terminal-notification', report.message || 'Needs your input', 'attention']);
    }
  } else {
    session._statusAttention = false;
  }
  if (report.state === 'busy') {
    if (markBusy(session)) events.push(['cli-busy-state', true]);
  } else if (markIdle(session)) {
    events.push(['cli-busy-state', false]);
  }
  return events;
}

/**
 * Does a status record (OpenCode's OSC 7501) say what this session does? A
 * record with an id is that session's: only `ownId`'s counts, and none while
 * the id is not known. The TUI's own record, with no id, sums up every session
 * it has open, so its work or its question may be another session's; only its
 * idle counts, since then nothing is pending at all.
 */
export function isOwnStatusReport(report: StatusReport, ownId?: string | null): boolean {
  if (report.id) return !!ownId && report.id === ownId;
  return report.state === 'idle';
}

const STATUS_OPEN = '\x1b]7501;';
const STATUS_RECORD_RE = /\x1b\]7501;([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
// A record is at most a few hundred bytes (title 192, message 2048): an
// unterminated start longer than this is not one, and is dropped.
const MAX_STATUS_CARRY = 4096;

/**
 * The complete OSC 7501 payloads in some terminal output, and what to keep
 * for the next chunk: an unterminated record, or the start of one ("\x1b]75").
 */
export function takeStatusRecords(text: string): { reports: string[]; rest: string } {
  const reports: string[] = [];
  let end = 0;
  for (const m of text.matchAll(STATUS_RECORD_RE)) {
    reports.push(m[1]);
    end = (m.index ?? 0) + m[0].length;
  }
  const tail = text.slice(end);
  let rest = '';
  const open = tail.lastIndexOf(STATUS_OPEN);
  if (open !== -1) {
    rest = tail.slice(open);
  } else {
    // The chunk may end inside the opening bytes themselves.
    for (let n = Math.min(STATUS_OPEN.length - 1, tail.length); n > 0; n--) {
      if (STATUS_OPEN.startsWith(tail.slice(-n))) { rest = tail.slice(-n); break; }
    }
  }
  return { reports, rest: rest.length > MAX_STATUS_CARRY ? '' : rest };
}
