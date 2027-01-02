// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Claude Code says of itself through its terminal: the title, its notifications and its status records.
//
// Busy or idle comes from two signals: the mark in front of the title, and the progress report (OSC 9;4), which every
// harness shares (wire-session-pty.ts). Since 2.1.352 a terminal that says it reads status records (OSC 7501), as
// herdr-core does, gets titles without a mark, and the records tell what the user is asked for. A terminal that does
// not answer in time keeps the marks, and then what waits for the user (a question, a permission, a plan) says nothing
// in the terminal but an idle title: Claude's own registry of the sessions that run (liveStatus) says that it waits.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { decodeField, statusFields } from './status-record';
import { DEFAULT_ACCOUNT } from '../claude-accounts';
import type { LiveStatus, StatusReport, TaskReport } from '../cli-state';
import { fieldOf } from '../../common/unknown-values';

const textOf = (said: unknown): string => (typeof said === 'string' ? said : '');

// Claude marks a working session by prefixing its terminal title with a spinner
// frame, and an idle one with U+2733. Versions through 2.1.227 used braille;
// 2.1.228+ use the four rotating half-circle glyphs U+25D0-U+25D3.
const SPINNER_MIN = 0x2800,
  SPINNER_MAX = 0x28ff;
const HALF_CIRCLE_MIN = 0x25d0,
  HALF_CIRCLE_MAX = 0x25d3;
const IDLE_MARK = '\u2733'; // ✳

/** What an OSC 0 title says about the session: 'busy', 'idle', or nothing. */
export function parseTitleState(title: unknown): 'busy' | 'idle' | null {
  const first = textOf(title).charAt(0);
  if (!first) return null;
  const code = first.charCodeAt(0);
  if ((code >= SPINNER_MIN && code <= SPINNER_MAX) || (code >= HALF_CIRCLE_MIN && code <= HALF_CIRCLE_MAX)) return 'busy';
  if (first === IDLE_MARK) return 'idle';
  return null;
}

/** A title Claude Code itself sets, which it does only once it has started: nothing it asks first has one. */
export function isOwnTitle(title: unknown): boolean {
  return parseTitleState(title) !== null || /^claude( code)?$/i.test(textOf(title).trim());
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
export const TITLED_NOTICE = 'Claude Code · ';
const ASKS_IN_TITLED = /^Claude (?:Code )?(?:needs your|wants to enter) /;

/** The text of a titled notice: after the session's title, when it is known, else after the first colon. */
export function textInTitled(notice: string, title: unknown): string {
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
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- fixed phrases, with nothing repeated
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

/**
 * The record of something that Claude runs in the background, which has an id: a command, or a call it moved there. It
 * says so again while it runs, and "clear" when it has ended. Null for any other record.
 */
export function parseTaskReport(payload: unknown): TaskReport | null {
  const { state = '', app = 'claude-code', id, title } = statusFields(payload);
  if (!id || !STATES.has(state) || app !== 'claude-code') return null;
  const name = decodeField(title);
  return { id, isRunning: state === 'working' || state === 'blocked', ...(name ? { title: name } : {}) };
}

/** Claude's own record has no id. */
export function statusId(): null {
  return null;
}

/** The folder of a Claude account (claude-accounts.ts): its id is the folder, 'default' is ~/.claude; one that is not known yet is the app's own. */
function configDirOf(account: string | undefined): string {
  if (account && account !== DEFAULT_ACCOUNT) return account;
  return (!account && process.env.CLAUDE_CONFIG_DIR) || join(homedir(), '.claude');
}

/**
 * The registry's file of each session read so far, with the files of the folder then, so that the folder is not read at
 * every look, and the other files of a process that runs with the same session id (`peers`, each with its stamp): the
 * look at one that was written since is what tells that it may now be the newest.
 */
interface KnownFile {
  file: string;
  listing: string;
  peers: Map<string, string>;
}
const registryFiles = new Map<string, KnownFile>();

interface RegistryEntry {
  pid?: unknown;
  sessionId?: unknown;
  status?: unknown;
  waitingFor?: unknown;
  updatedAt?: unknown;
}

/** Whether a process runs. Signal 0 only asks (on Windows too); EPERM is a process of another user, which runs; a pid that is not a pid (0 would reach the whole group) is no process. */
function runs(pid: unknown): boolean {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return fieldOf(error, 'code') === 'EPERM';
  }
}

/** When a file was written and how long it is (stat is cheaper than a read and a parse); empty when it is not there. */
function stampOf(file: string): string {
  try {
    const { mtimeMs, size } = statSync(file);
    return `${mtimeMs}:${size}`;
  } catch {
    return '';
  }
}

/** Whether a file of another live process of the session was written, or went, since it was looked at. */
function peersMoved(known: KnownFile): boolean {
  for (const [file, stamp] of known.peers) if (stampOf(file) !== stamp) return true;
  return false;
}

/** One file of the registry, or null when it is not there, is half written, is another session's, or is left by a process that is gone. */
function readEntry(file: string, sessionId: string): RegistryEntry | null {
  try {
    const entry = JSON.parse(readFileSync(file, 'utf8')) as RegistryEntry | null;
    return entry?.sessionId === sessionId && typeof entry.status === 'string' && runs(entry.pid) ? entry : null;
  } catch {
    return null;
  }
}

/** The files of the registry (not the `.key` ones beside them), or none when there is no folder: Claude Code is older, or has not run. */
function registryNames(dir: string): string[] {
  try {
    return readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }
}

interface LiveFile {
  file: string;
  entry: RegistryEntry;
  stamp: string;
}

/** The file of a session: the one that was updated last, when a process that is still there, or a pid that another program has taken, leaves another with its id. The others of a process that runs are its peers. */
function findEntry(dir: string, names: string[], sessionId: string): { file: string; entry: RegistryEntry; peers: Map<string, string> } | null {
  const live: LiveFile[] = [];
  for (const name of names) {
    const file = join(dir, name);
    const stamp = stampOf(file); // before the read: a write between the two shows at the next look
    const entry = readEntry(file, sessionId);
    if (entry) live.push({ file, entry, stamp });
  }
  const updated = (one: LiveFile): number => (typeof one.entry.updatedAt === 'number' ? one.entry.updatedAt : 0);
  const newest = live.reduce<LiveFile | undefined>((best, one) => (best && updated(best) >= updated(one) ? best : one), undefined);
  if (!newest) return null;
  const peers = new Map(live.filter((one) => one !== newest).map((one) => [one.file, one.stamp]));
  return { file: newest.file, entry: newest.entry, peers };
}

/**
 * What Claude Code says of one of its sessions in its own registry (`sessions/<pid>.json` in the account's folder; its
 * `status` and `waitingFor` are what `claude agents --json` documents): whether it works, and whether it waits for the
 * user to answer something it asked. It does not go through the terminal, so it is there when the terminal did not
 * answer the query of the status records, and it is written when the state changes: before the title, or a few
 * milliseconds after it. `waitingFor` is "input needed" for a question of Claude's or of an MCP server's,
 * "permission prompt" for a permission and for the approval of a plan, "sandbox request" and "worker request": each one
 * is asked of the user. A "dialog open" is one that the user opened (/model, /config...): it asks nothing.
 * Null when there is no file for the session, or only a file of a process that is gone.
 */
export function liveStatus(account: string | undefined, sessionId: string): LiveStatus | null {
  const dir = join(configDirOf(account), 'sessions');
  const key = `${dir}\0${sessionId}`;
  const names = registryNames(dir);
  const listing = names.join('\0');
  const known = registryFiles.get(key);
  // The file it used is the one of a process that runs, no file has come or gone, and no other file of a live process of the session was written since: that is all it looks at. Else the folder is read again, and the newest file of a process that runs wins.
  let entry = known && known.listing === listing && !peersMoved(known) ? readEntry(known.file, sessionId) : null;
  if (!entry) {
    const found = findEntry(dir, names, sessionId);
    if (found) registryFiles.set(key, { file: found.file, listing, peers: found.peers });
    else registryFiles.delete(key);
    entry = found?.entry ?? null;
  }
  if (!entry) return null;
  return { busy: entry.status === 'busy', waiting: entry.status === 'waiting' && entry.waitingFor !== 'dialog open' };
}
