// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files that go with a message to a session, on the computer and on the phone:
// how much one may weigh, and how their paths on the computer are written into
// the terminal (Claude Code turns a pasted image path into an image and any CLI
// can read a path).

/** A file saved for a session is at most this big (one message carries it). */
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const TOO_LARGE = 'Too large (max 8 MB)';

// A path made only of these needs no quotes in a shell.
const PLAIN_PATH = /^[A-Za-z0-9_\-.,/:@%+=]+$/;
const PLAIN_WINDOWS_PATH = /^[A-Za-z0-9_\-.,/\\:@%+=~]+$/;
const WINDOWS_PATH = /^[A-Za-z]:[\\/]/;

/**
 * A path as a shell reads it: single-quoted when it has a space or a shell
 * character. A Windows one in double quotes, as Explorer copies it: cmd and
 * PowerShell both read them, and a \\ is nothing special there.
 */
function shellQuote(path: string): string {
  if (WINDOWS_PATH.test(path)) return PLAIN_WINDOWS_PATH.test(path) ? path : `"${path}"`;
  return PLAIN_PATH.test(path) ? path : `'${path.replace(/'/g, "'\\''")}'`;
}

/** The paths as one bracketed paste, separated by spaces. */
function pasteText(paths: string[]): string {
  return `\x1b[200~${paths.map(shellQuote).join(' ')}\x1b[201~`;
}

/**
 * What Send writes to the terminal, in order, and when Enter follows: the
 * typed text, then the paths as a paste, then Enter. Enter waits 300 ms
 * after a paste, for Claude Code to read the pasted images; after text
 * alone a moment is enough (a TUI reads text and Enter written together as
 * a paste, and keeps the Enter as a new line).
 */
function terminalSend(text: string, paths: string[]): { writes: string[]; enterAfterMs: number } {
  if (!paths.length) return { writes: text ? [text] : [], enterAfterMs: 80 };
  const writes: string[] = [];
  if (text) writes.push(text.trimEnd() === text ? `${text} ` : text);
  writes.push(pasteText(paths));
  return { writes, enterAfterMs: 300 };
}

const MAX_NAME_LENGTH = 120;

/**
 * A file name the computer accepts: no slashes or control characters (a newline in a pasted path would press Enter),
 * not empty, not too long, with a short extension kept at the end.
 */
function attachmentName(name: string): string {
  const clean = (name || '').replace(/[\p{Cc}/\\]/gu, '_').trim();
  if (!clean || clean === '.' || clean === '..') return 'attachment';
  const dot = clean.lastIndexOf('.');
  const ext = dot > 0 && /^\.[A-Za-z0-9]{1,10}$/.test(clean.slice(dot)) ? clean.slice(dot) : '';
  const stem = Array.from(ext ? clean.slice(0, dot) : clean);
  return stem.slice(0, MAX_NAME_LENGTH - ext.length).join('') + ext;
}

export { MAX_ATTACHMENT_BYTES, TOO_LARGE, shellQuote, pasteText, terminalSend, attachmentName };
