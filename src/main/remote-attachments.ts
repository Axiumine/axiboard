// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files a paired phone puts on this computer for a session: a photo or file
// from the phone's attach button. They are stored under
// <dir>/<session id>/ and the absolute path goes back to the phone, which
// pastes it into the session (Claude Code turns a pasted image path into an
// attachment; any CLI can read a path). Files older than a week are removed
// whenever one is saved.

import fs from 'fs';
import path from 'path';
import { codeOf } from '../common/unknown-values';

const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_ID = /^[A-Za-z0-9_-]{1,200}$/;
// Bytes, not characters: a file name is at most 255 bytes. This leaves room for a "-2" counter.
const MAX_STORED_NAME_BYTES = 200;
const MAX_EXTENSION_BYTES = 16;
const bytes = (text: string): number => Buffer.byteLength(text);

/** The start of `text` that fits in `limit` bytes of UTF-8, without cutting a character. */
function fitBytes(text: string, limit: number): string {
  let out = '';
  let used = 0;
  for (const char of text) {
    used += bytes(char);
    if (used > limit) break;
    out += char;
  }
  return out;
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** YYYYMMDD-HHMMSS in the computer's time. */
function stamp(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function isBaseName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.trim() !== '' &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('\\') &&
    // A newline in a pasted path would press Enter in a terminal.
    // eslint-disable-next-line no-control-regex -- the control characters of a name are what is looked for
    !/[\x00-\x1f\x7f]/.test(name) &&
    path.basename(name) === name
  );
}

/** The path is a real folder here, not a link to somewhere else. */
function isRealDirectory(p: string): boolean {
  try {
    const stat = fs.lstatSync(p);
    return stat.isDirectory() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

/** The folder for the session, created if needed; null when it or `dir` is a link or not a folder. */
function sessionFolder(dir: string, sessionId: string): string | null {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!isRealDirectory(dir)) return null;
  const folder = path.join(dir, sessionId);
  if (!fs.lstatSync(folder, { throwIfNoEntry: false })) fs.mkdirSync(folder, { mode: 0o700 });
  return isRealDirectory(folder) ? folder : null;
}

/** Remove the files older than a week of one session folder, and the folder once it is empty. */
function pruneFolder(folder: string, now: number): void {
  try {
    for (const file of fs.readdirSync(folder)) {
      try {
        const target = path.join(folder, file);
        const stat = fs.lstatSync(target);
        if (stat.isFile() && now - stat.mtimeMs > KEEP_MS) fs.unlinkSync(target);
      } catch {
        // Gone already, or in use: the next save looks again.
      }
    }
    if (fs.readdirSync(folder).length === 0) fs.rmdirSync(folder);
  } catch {
    // A folder that cannot be read is left as it is.
  }
}

/** Remove files older than a week from every session folder. Best effort. */
function prune(dir: string, now: number): void {
  let sessions: string[];
  try {
    sessions = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const session of sessions) {
    const folder = path.join(dir, session);
    if (isRealDirectory(folder)) pruneFolder(folder, now);
  }
}

export interface SavedAttachment {
  ok: true;
  path: string;
  bytes: number;
}

export interface AttachmentFailure {
  ok: false;
  error: string;
}

/** Where attachments go, and the clock that names them. */
interface Store {
  dir: string;
  now: () => number;
}

/** Writes the file under a name nothing has yet. */
function store({ dir, now }: Store, sessionId: string, name: string, buffer: Buffer): SavedAttachment | AttachmentFailure {
  const ext = path.extname(name);
  const folder = sessionFolder(dir, sessionId);
  if (!folder) return { ok: false, error: 'The attachments folder is not usable' };

  const stem = name.slice(0, name.length - ext.length);
  const prefix = stamp(now());
  const room = MAX_STORED_NAME_BYTES - bytes(ext) - prefix.length - 1;
  const base = `${prefix}-${fitBytes(stem, room)}`;
  for (let n = 1; ; n++) {
    const counter = n === 1 ? '' : `-${n}`;
    const file = path.join(folder, `${base}${counter}${ext}`);
    let fd: number;
    try {
      fd = fs.openSync(file, 'wx', 0o600);
    } catch (err) {
      if (codeOf(err) === 'EEXIST') continue;
      throw err;
    }
    try {
      fs.writeFileSync(fd, buffer);
    } catch (err) {
      try {
        fs.unlinkSync(file);
      } catch {
        // What could not be written may not be there to remove.
      }
      throw err;
    } finally {
      fs.closeSync(fd);
    }
    prune(dir, now());
    return { ok: true, path: file, bytes: buffer.length };
  }
}

export function createAttachments({ dir, now = Date.now }: { dir: string; now?: () => number }): {
  save(sessionId: unknown, name: unknown, buffer: Buffer | null | undefined): SavedAttachment | AttachmentFailure;
} {
  function save(sessionId: unknown, name: unknown, buffer: Buffer | null | undefined): SavedAttachment | AttachmentFailure {
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, one character class of 200 at most
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return { ok: false, error: 'Not a session id' };
    if (!isBaseName(name)) return { ok: false, error: 'Not a file name' };
    const ext = path.extname(name);
    if (bytes(ext) > MAX_EXTENSION_BYTES) return { ok: false, error: 'Not a file name' };
    if (!buffer || buffer.length === 0) return { ok: false, error: 'The file is empty' };
    try {
      return store({ dir, now }, sessionId, name, buffer);
    } catch (err) {
      console.error('Could not save a session attachment:', err);
      return { ok: false, error: 'Could not save the file' };
    }
  }

  return { save };
}
