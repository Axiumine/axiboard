// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a squad (designs 8 and 9), in DATA_DIR/squads/<squadId>/:
//   messages/<NNNN>-<from>-to-<to>.md  one per message, numbered in order: From:,
//                                      To:, Subject: and At: lines, an empty line, the body
//   cursors/<name>                     the last number a member has read
//   status/<name>.md                   what a member does: Issue:, Files:, Next:,
//                                      Blocked: and At: lines
//   claims.json                        the files the members claim, until when:
//                                      [{ path, by, until }], absolute paths; one that
//                                      ends with / claims all that is under it
//   story.md                           the members, their status, the claims and
//                                      every message, for the user
// A squad id and a name are checked before they reach a path. Messages are
// agents' words about the user's work: the folders and files are the user's
// alone (0700 and 0600).

import fs from 'fs';
import path from 'path';
import { codeOf, fieldsIn, isList } from '../common/unknown-values';

export interface SquadMessage {
  number: number;
  from: string | null;
  to: string | null;
  subject: string;
  at: string | null;
  body: string;
}

interface MessageFile {
  number: number;
  file: string;
}

export interface SquadStatus {
  issue?: string;
  files?: string;
  next?: string;
  blocked?: string;
  at?: string;
}

export interface SquadClaim {
  path: string;
  by: string;
  until: string;
}

/** `paths`, from `folder`, to be claimed for `minutes`. */
interface ClaimRequest {
  folder: string;
  paths: string[];
  minutes: number;
}

export interface SquadMember {
  name: unknown;
  cli?: unknown;
  project?: unknown;
  state?: unknown;
}

type StatusKey = 'issue' | 'files' | 'next' | 'blocked';
type StatusField = readonly [StatusKey, string];

export interface SquadStore {
  post(message: { squadId: string; from: string; to: string; subject: string; body: string }): { number: number; file: string };
  unread(squadId: string, name: string, options?: { peek?: boolean }): SquadMessage[];
  writeStory(squadId: string, members: SquadMember[]): string;
  setStatus(squadId: string, name: string, fields: Partial<Record<StatusKey, unknown>>): SquadStatus | null;
  statusOf(squadId: string, name: string): SquadStatus | null;
  claim(squadId: string, name: string, wanted: ClaimRequest): { conflicts: SquadClaim[] };
  release(squadId: string, name: string, paths: string[] | null, folder?: string | null): number;
  claims(squadId: string): SquadClaim[];
}

const SQUAD_ID = /^[A-Za-z0-9_-]{1,100}$/;
// A member's name (session-control.js), or "all" and "owner", which are names too.
const NAME = /^[a-z][a-z0-9-]{0,23}$/;
const MESSAGE_FILE = /^(\d{4,})-.+\.md$/;
const ALL = 'all';
const STATUS_FIELDS: StatusField[] = [
  ['issue', 'Issue'],
  ['files', 'Files'],
  ['next', 'Next'],
  ['blocked', 'Blocked'],
];

const numbered = (number: number): string => String(number).padStart(4, '0');
// What goes in a cell of a Markdown table stays in that cell.
function cell(value: unknown): string {
  const written = String(value);
  return value === null || value === undefined || value === '' ? '—' : written.replace(/\s+/g, ' ').replace(/\|/g, '\\|');
}

function checked(name: string): string {
  if (!NAME.test(name)) throw new Error('not a name in a squad');
  return name;
}

/** A file written whole: whoever reads it never sees half of it. */
function writeWhole(file: string, text: string): void {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, text, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function squadFolders(dir: string) {
  function squadDir(squadId: string): string {
    if (!SQUAD_ID.test(squadId)) throw new Error('not a squad id');
    return path.join(dir, squadId);
  }

  /** A folder of the squad, made when it is not there yet. */
  function folder(squadId: string, ...parts: string[]): string {
    const full = path.join(squadDir(squadId), ...parts);
    fs.mkdirSync(full, { recursive: true, mode: 0o700 });
    return full;
  }

  return { squadDir, folder };
}

type Folders = ReturnType<typeof squadFolders>;

// --- Messages ---

function readMessage({ number, file }: MessageFile): SquadMessage {
  const text = fs.readFileSync(file, 'utf8');
  const end = text.indexOf('\n\n');
  const fields: Record<string, string> = {};
  for (const line of (end < 0 ? text : text.slice(0, end)).split('\n')) {
    const colon = line.indexOf(': ');
    if (colon > 0) fields[line.slice(0, colon)] = line.slice(colon + 2);
  }
  return {
    number,
    from: fields.From ?? null,
    to: fields.To ?? null,
    subject: fields.Subject ?? '',
    at: fields.At ?? null,
    body: end < 0 ? '' : text.slice(end + 2),
  };
}

function messageLog({ squadDir, folder }: Folders, now: () => number) {
  /** The squad's messages as { number, file }, in order. */
  function messageFiles(squadId: string): MessageFile[] {
    const messagesDir = path.join(squadDir(squadId), 'messages');
    let names: string[];
    try {
      names = fs.readdirSync(messagesDir);
    } catch (err) {
      if (codeOf(err) === 'ENOENT') return [];
      throw err;
    }
    return names
      .map((name) => ({ number: Number(MESSAGE_FILE.exec(name)?.[1]), file: path.join(messagesDir, name) }))
      .filter((entry) => Number.isSafeInteger(entry.number) && entry.number > 0)
      .sort((a, b) => a.number - b.number);
  }

  /** Store a message under the next number: { number, file }. */
  function post({ squadId, from, to, subject, body }: { squadId: string; from: string; to: string; subject: string; body: string }): { number: number; file: string } {
    checked(from);
    checked(to);
    if (typeof subject !== 'string' || /[\r\n]/.test(subject)) throw new Error('a subject is one line');
    const messagesDir = folder(squadId, 'messages');
    const number = (messageFiles(squadId).at(-1)?.number ?? 0) + 1;
    const file = path.join(messagesDir, `${numbered(number)}-${from}-to-${to}.md`);
    const at = new Date(now()).toISOString();
    fs.writeFileSync(file, `From: ${from}\nTo: ${to}\nSubject: ${subject}\nAt: ${at}\n\n${body}`, { flag: 'wx', mode: 0o600 });
    return { number, file };
  }

  return { messageFiles, post };
}

/** How far each member has read. */
function reading({ squadDir, folder }: Folders, messageFiles: (squadId: string) => MessageFile[]) {
  function cursorFile(squadId: string, name: string): string {
    return path.join(squadDir(squadId), 'cursors', checked(name));
  }

  function readCursor(squadId: string, name: string): number {
    let text: string;
    try {
      text = fs.readFileSync(cursorFile(squadId, name), 'utf8');
    } catch (err) {
      if (codeOf(err) === 'ENOENT') return 0;
      throw err;
    }
    const number = Number(text.trim());
    return Number.isSafeInteger(number) && number > 0 ? number : 0;
  }

  /**
   * The messages to `name`, and to all but its own, that it has not read:
   * [{ number, from, to, subject, at, body }]. They are read from then on,
   * unless `peek`.
   */
  return function unread(squadId: string, name: string, { peek = false }: { peek?: boolean } = {}): SquadMessage[] {
    const after = readCursor(squadId, name);
    const newer = messageFiles(squadId).filter((entry) => entry.number > after);
    const messages = newer.map(readMessage).filter((message) => message.to === name || (message.to === ALL && message.from !== name));
    if (!peek && newer.length) {
      folder(squadId, 'cursors');
      writeWhole(cursorFile(squadId, name), String(Math.max(...newer.map((entry) => entry.number))));
    }
    return messages;
  };
}

// --- Status (design 9) ---

function statusBoard({ squadDir, folder }: Folders, now: () => number) {
  function statusFile(squadId: string, name: string): string {
    return path.join(squadDir(squadId), 'status', `${checked(name)}.md`);
  }

  /** What a member said it does: { issue?, files?, next?, blocked?, at }, or null. */
  function statusOf(squadId: string, name: string): SquadStatus | null {
    let text: string;
    try {
      text = fs.readFileSync(statusFile(squadId, name), 'utf8');
    } catch (err) {
      if (codeOf(err) === 'ENOENT') return null;
      throw err;
    }
    const status: SquadStatus = {};
    const fieldList: (readonly [keyof SquadStatus, string])[] = [...STATUS_FIELDS, ['at', 'At']];
    for (const line of text.split('\n')) {
      const colon = line.indexOf(': ');
      const key = colon > 0 && fieldList.find(([, label]) => label === line.slice(0, colon))?.[0];
      if (key) status[key] = line.slice(colon + 2);
    }
    return status;
  }

  /**
   * Set what a member does. A field left out stays as it was, an empty one
   * goes; each is one line. Returns the status as it is now.
   */
  function setStatus(squadId: string, name: string, fields: Partial<Record<StatusKey, unknown>>): SquadStatus | null {
    const status: SquadStatus = { ...statusOf(squadId, name) };
    for (const [key] of STATUS_FIELDS) {
      const given = fields[key];
      const written = String(given);
      if (given === undefined) continue;
      const value = written.replace(/\s+/g, ' ').trim();
      if (value) status[key] = value;
      else Reflect.deleteProperty(status, key);
    }
    status.at = new Date(now()).toISOString();
    const lines = STATUS_FIELDS.filter(([key]) => status[key]).map(([key, label]) => `${label}: ${status[key]}`);
    folder(squadId, 'status');
    const setAt = `At: ${status.at}`;
    writeWhole(statusFile(squadId, name), `${[...lines, setAt].join('\n')}\n`);
    return statusOf(squadId, name);
  }

  return { statusOf, setStatus };
}

// --- Claimed files (design 9) ---

/** A path as claims have it: absolute from `folder`, with a / at the end for a folder. */
function claimPath(folder: string, given: string): string {
  const resolved = path.resolve(folder, given);
  return /[\\/]$/.test(given) && !resolved.endsWith(path.sep) ? resolved + path.sep : resolved;
}

const isFolder = (claimed: string): boolean => claimed.endsWith(path.sep);
/** Does a claim of a folder take in this path: what is under it, or itself written without its /? */
const takesIn = (folderPath: string, other: string): boolean => other.startsWith(folderPath) || other === folderPath.slice(0, -1);
const meet = (a: string, b: string): boolean => a === b || (isFolder(a) && takesIn(a, b)) || (isFolder(b) && takesIn(b, a));

/** Whether an item of the claims' file is a claim: it may be anything, nothing at all too. */
function isClaim(item: unknown): item is SquadClaim {
  const { path: claimed, by, until } = fieldsIn(item);
  return typeof claimed === 'string' && typeof by === 'string' && typeof until === 'string';
}

/** All the claims of the file, those over too: [{ path, by, until }]. */
function readClaims(file: string): SquadClaim[] {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return [];
    throw err;
  }
  const list: unknown = JSON.parse(text);
  return isList(list) ? list.filter(isClaim) : [];
}

function claimBook({ squadDir, folder: makeFolder }: Folders, now: () => number) {
  const claimsFile = (squadId: string): string => path.join(squadDir(squadId), 'claims.json');
  const isOn = (claim: SquadClaim): boolean => Date.parse(claim.until) > now();

  /** Keep only the claims that are not over. */
  function saveClaims(squadId: string, list: SquadClaim[]): void {
    makeFolder(squadId);
    writeWhole(claimsFile(squadId), `${JSON.stringify(list.filter(isOn), null, 2)}\n`);
  }

  /** The claims that are not over, in the order they were made: [{ path, by, until }]. */
  function claims(squadId: string): SquadClaim[] {
    return readClaims(claimsFile(squadId))
      .filter(isOn)
      .map(({ path: claimed, by, until }) => ({ path: claimed, by, until }));
  }

  /**
   * Claim `paths` (from `folder`) for `minutes`. It is always recorded, as in
   * crew; the claims of others that it meets are { conflicts: [{ path, by, until }] }.
   * A path claimed again takes the new time.
   */
  function claim(squadId: string, name: string, { folder, paths, minutes }: ClaimRequest): { conflicts: SquadClaim[] } {
    checked(name);
    const wanted = [...new Set(paths.map((given) => claimPath(folder, given)))];
    const list = claims(squadId);
    const conflicts = list.filter((other) => other.by !== name && wanted.some((own) => meet(own, other.path)));
    const until = new Date(now() + minutes * 60_000).toISOString();
    const kept = list.filter((other) => other.by !== name || !wanted.includes(other.path));
    saveClaims(squadId, [...kept, ...wanted.map((own) => ({ path: own, by: name, until }))]);
    return { conflicts };
  }

  /** Take away a member's claims of `paths` (from `folder`), or all of them with null. Returns how many. */
  function release(squadId: string, name: string, paths: string[] | null, folder: string | null = null): number {
    checked(name);
    const named = paths && new Set(paths.map((given) => claimPath(folder ?? path.sep, given)));
    const list = claims(squadId);
    const kept = list.filter((other) => other.by !== name || (named && !named.has(other.path)));
    if (kept.length !== list.length) saveClaims(squadId, kept);
    return list.length - kept.length;
  }

  return { claims, claim, release };
}

// --- The story ---

/** What story.md tells. */
interface Story {
  members: SquadMember[];
  statuses: [string, SquadStatus][];
  held: SquadClaim[];
  messages: SquadMessage[];
}

function storyText({ members, statuses, held, messages }: Story): string {
  const lines = ['# Squad messages', '', '| Name | CLI | Project | State |', '|---|---|---|---|', ...members.map((member) => `| ${[member.name, member.cli, member.project, member.state].map(cell).join(' | ')} |`), ''];
  if (statuses.length) {
    lines.push('## Status', '');
    for (const [name, status] of statuses) {
      lines.push(`### ${name}`, '', ...STATUS_FIELDS.filter(([key]) => status[key]).map(([key, label]) => `${label}: ${status[key]}`), `At: ${status.at}`, '');
    }
  }
  if (held.length) {
    lines.push('## Claimed files', '', '| Path | By | Until |', '|---|---|---|', ...held.map((one) => `| ${[one.path, one.by, one.until].map(cell).join(' | ')} |`), '');
  }
  lines.push('## Messages', '');
  if (!messages.length) lines.push('None yet.', '');
  for (const message of messages) {
    lines.push(`### ${numbered(message.number)} · ${message.from} → ${message.to}: ${message.subject}`, '', `At: ${message.at}`, '', message.body, '');
  }
  return lines.join('\n');
}

/** `now()` gives the time of a message, in milliseconds. */
export function createSquadStore({ dir, now = Date.now }: { dir: string; now?: () => number }): SquadStore {
  const folders = squadFolders(dir);
  const { messageFiles, post } = messageLog(folders, now);
  const unread = reading(folders, messageFiles);
  const { statusOf, setStatus } = statusBoard(folders, now);
  const { claims, claim, release } = claimBook(folders, now);

  /** story.md, written again: its members ({ name, cli, project, state }), what they do, the claims and every message. Returns the file. */
  function writeStory(squadId: string, members: SquadMember[]): string {
    const messages = messageFiles(squadId).map(readMessage);
    // A name that cannot be a file's has no status.
    const statuses = members
      .filter((member) => NAME.test(String(member.name)))
      .map((member): [string, SquadStatus | null] => [String(member.name), statusOf(squadId, String(member.name))])
      .filter((entry): entry is [string, SquadStatus] => entry[1] !== null && Boolean(entry[1]));
    const text = storyText({ members, statuses, held: claims(squadId), messages });
    const file = path.join(folders.folder(squadId), 'story.md');
    writeWhole(file, text);
    return file;
  }

  return { post, unread, writeStory, setStatus, statusOf, claim, release, claims };
}
