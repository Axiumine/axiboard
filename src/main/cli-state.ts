// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How what a CLI reports moves a live session's busy and attention flags.
//
// One place for every source: the terminal title (OSC 0/2), progress reports
// (OSC 9;4) and status records (OSC 7501: OpenCode's and Claude's). Each returns whether
// something changed, or the events to send, and main.js sends them.

/** The flags of a live session that what a CLI reports moves. */
export interface CliStateSession {
  _cliBusy?: boolean;
  _oscIdle?: boolean;
  _needsAttention?: boolean;
  _statusAttention?: boolean;
  /** Its own status record says that it works (OpenCode's). */
  _recordBusy?: boolean;
}

/**
 * A status record: what a CLI reports of its own state. With `own`, it is this session's though it has no id, and says
 * only whether the CLI waits for the user: any state but 'attention' is that it does not.
 */
export interface StatusReport {
  /** 'busy', 'attention' or 'idle'; a record may say another. */
  state?: string;
  message?: string;
  id?: string;
  own?: boolean;
}

/** A status record of something the CLI runs in the background. */
export interface TaskReport {
  id: string;
  isRunning: boolean;
  title?: string;
}

/**
 * What a CLI says of a session outside its terminal (Claude's registry of the sessions that run, claude-signals.ts), for
 * a terminal that does not give its status records: whether it works, and whether it waits for the user to answer
 * something it asked (a question, a permission, the approval of a plan).
 */
export interface LiveStatus {
  busy: boolean;
  waiting: boolean;
}

/** An event to send for a session: [channel, ...args]. */
export type StatusEvent = [string, ...unknown[]];

/** The CLI started working. Clears a pending attention: the user answered, unless its status record still asks. */
export function markBusy(session: CliStateSession): boolean {
  if (session._cliBusy) return false;
  session._cliBusy = true;
  session._oscIdle = false;
  session._needsAttention = !!session._statusAttention;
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
  const wasAsking = !!session._statusAttention;
  session._statusAttention = report.state === 'attention';
  if (session._statusAttention && !wasAsking) {
    session._needsAttention = true;
    events.push(['terminal-notification', report.message || 'Needs your input', 'attention']);
  }
  // Answered, or dropped with Escape, after which nothing else may come: the mark goes wherever it is shown.
  if (wasAsking && !session._statusAttention) {
    session._needsAttention = false;
    events.push(['terminal-notification', '', 'answered']);
  }
  if (report.own) return events;
  session._recordBusy = report.state === 'busy';
  if (session._recordBusy ? markBusy(session) : markIdle(session)) events.push(['cli-busy-state', session._recordBusy]);
  return events;
}

/**
 * Does a status record (OSC 7501) say what this session does? Claude's does
 * (`own`). Of OpenCode's, a record with an id is that session's: only `ownId`'s counts, and none while
 * the id is not known. The TUI's own record, with no id, sums up every session
 * it has open, so its work or its question may be another session's; only its
 * idle counts, since then nothing is pending at all.
 */
export function isOwnStatusReport(report: StatusReport, ownId?: string | null): boolean {
  if (report.own) return true;
  if (report.id) return !!ownId && report.id === ownId;
  return report.state === 'idle';
}

// A title or a progress report is short; what is longer (a clipboard's text, an image) is read by nothing here.
const MAX_ESCAPE_CARRY = 4096;

/** The last OSC of some output, when its end is not there; another ESC than the one its end may begin with breaks it off, and it is never finished. */
function openOsc(text: string): string {
  const start = text.lastIndexOf('\x1b]');
  if (start === -1 || text.includes('\x07', start)) return '';
  const next = text.indexOf('\x1b', start + 1);
  return next === -1 || next === text.length - 1 ? text.slice(start) : '';
}

/**
 * The escape sequence that some terminal output ends in the middle of, to be read with the next chunk; '' when there is
 * none. A terminal hands its output over in pieces of 4 KB or less, cut anywhere, and what says that a turn ended is
 * written once.
 */
export function unfinishedEscape(text: string): string {
  const osc = openOsc(text);
  if (osc) return osc.length > MAX_ESCAPE_CARRY ? '' : osc;
  const last = text.lastIndexOf('\x1b');
  const tail = last === -1 ? '' : text.slice(last);
  return tail === '\x1b' || (tail.startsWith('\x1b[') && /^[\d;?]{0,32}$/.test(tail.slice(2))) ? tail : '';
}

// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- an OSC sequence is made of ESC and BEL: they are what is looked for
const OSC_RE = /\x1b](\d+);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;

/** The complete OSC sequences in some terminal output, in the order they were written. */
export function oscSequences(text: string): { code: string; payload: string }[] {
  return Array.from(text.matchAll(OSC_RE), ([, code = '', payload = '']) => ({ code, payload }));
}
