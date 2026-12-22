// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Takes the secrets out of a text of an agent setup before it is shown or kept.
// It goes further than redact(): here nobody cut the text first, and a value
// that only looks like a secret is better hidden than saved.
import { redact } from '../activity/redact';
import type { SetupEntry } from './compare';

/** A keyed fingerprint of an original text: the only trace of it that may be kept. */
export type Hash = (original: string) => string;

export const HIDDEN = '••••';
/** Far above a hook's command: what is added at the end of one must be seen. */
const MAX_TEXT = 4000;
const CUT = '… (the rest is not shown: open the file)';

const PEM = /-----BEGIN[\s\S]*?(?:-----END[^\n]*|$)/g;
const ADDRESS = /\b[a-z][a-z0-9+.-]{0,30}:\/\/\S+/gi;
/** What closes around an address and is not part of it. */
const CLOSING = new Set(['"', "'", '`', ')', ']', '}', ';', ',']);
const ASSIGNED_NAME = /(?<!\w)[A-Z_][A-Z0-9_]*=/g;
/** The pieces a shell writes a value in: quotes, $( ) and backticks are part of it, closed or not. */
const VALUE_PIECES = [/"(?:\\.|[^"\\])*"?/y, /'[^']*'?/y, /\$\([^)]*\)?/y, /`[^`]*`?/y, /\\./y, /[^\s"'`\\;&|<>()$]+/y, /\$/y];
/** A password by its name, in any case, as a connection string writes it too (Pwd=); then what it is given. */
const PASSWORD = /(?:password|passwd|pwd)["']?[ \t]?(?:=|:(?=[ \t"']))[ \t]?/gi;
const PASSWORD_VALUES = [/"[^"]*"|'[^']*'/y, /\$\([^()]*\)|[^\s"';]+/y];
const EXPANDED = /^["']?\$(?:\w+|\{\w+\}|\([^()]*\))["']?$/;
const UUID = /\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/gi;
/** The shape of a cloud secret key, which its slashes cut into harmless-looking pieces. */
const SLASHED_KEY = /(?<![\w+/=])[A-Za-z0-9+/]{40}(?![\w+/=])/g;
const DASHED_RUN = /[\w+=-]{20,}/g;
const RUN = /[\w+=]{12,}/g;
const QUOTED = /(["'`])(?:(?!\1)[^\s/]){16,}\1/g;
/** A line of a script that speaks of a secret: every text it quotes is taken for one. */
const SPEAKS_OF_SECRETS = /token|secret|passw|passphrase|pwd|api[_-]?key|private[_-]?key|credential|authorization|bearer|cookie/i;
const ANY_QUOTED = /(["'`])(?:\\.|(?!\1)[^\\])+\1/g;

/** A variable by its name, quoted: not a value. */
const VARIABLE = /^.\$\{?[A-Za-z_]\w*\}?.$/;

const isMixed = (text: string): boolean => /[a-z]/i.test(text) && /\d/.test(text);
/** Capitals, small letters and digits together: a generated text more often than a word. */
const isRandom = (text: string): boolean => /[a-z]/.test(text) && /[A-Z]/.test(text) && /\d/.test(text);

/** An address down to its scheme and host: no user, path or query. */
export function hostOf(address: string): string | null {
  try {
    const url = new URL(address);
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

function maskAddress(match: string): string {
  let end = match.length;
  while (CLOSING.has(match.charAt(end - 1))) end -= 1;
  const host = hostOf(match.slice(0, end));
  return (host === null ? HIDDEN : `${host}/…`) + match.slice(end);
}

/** Where the run of pieces that starts at `from` ends; each piece is a sticky expression. */
export function endOfPieces(text: string, from: number, pieces: readonly RegExp[]): number {
  let at = from;
  for (;;) {
    const next = pieces.find(piece => {
      piece.lastIndex = at;
      return piece.test(text);
    });
    if (!next) return at;
    at = next.lastIndex;
  }
}

/** NAME=value, whatever the value, becomes NAME=••••. */
function maskAssignments(text: string): string {
  let out = '';
  let done = 0;
  for (const { index, 0: name } of text.matchAll(ASSIGNED_NAME)) {
    const from = index + name.length;
    // A name inside a value already hidden.
    if (index < done) continue;
    const end = endOfPieces(text, from, VALUE_PIECES);
    if (end === from) continue;
    out += text.slice(done, from) + HIDDEN;
    done = end;
  }
  return out + text.slice(done);
}

/** Unlike a shell, a connection string does not end a value at & or |. */
function maskPasswords(text: string): string {
  let out = '';
  let done = 0;
  for (const { index, 0: name } of text.matchAll(PASSWORD)) {
    const from = index + name.length;
    const value = PASSWORD_VALUES.map(piece => {
      piece.lastIndex = from;
      return piece.exec(text)?.[0];
    }).find(found => found !== undefined);
    if (index < done || value === undefined || EXPANDED.test(value)) continue;
    out += text.slice(done, from) + HIDDEN;
    done = from + value.length;
  }
  return out + text.slice(done);
}

const maskRun = (run: string): string => {
  // The name of an assignment already masked stays.
  if (/^[A-Z_][A-Z0-9_]*=$/.test(run)) return run;
  return run.length >= 24 || isMixed(run) ? HIDDEN : run;
};

const maskQuoted = (quoted: string, quote: string): string => (VARIABLE.test(quoted) ? quoted : `${quote}${HIDDEN}${quote}`);

const maskRandom = (run: string): string => (isRandom(run) ? HIDDEN : run);

export function maskText(text: string): string {
  // redact() has a mark of its own: one is enough here.
  const placed = redact(text.replace(PEM, HIDDEN).replace(ADDRESS, maskAddress)).replaceAll('***', HIDDEN);
  return maskAssignments(maskPasswords(placed))
    .replace(UUID, HIDDEN)
    .replace(SLASHED_KEY, maskRandom)
    .replace(DASHED_RUN, maskRandom)
    .replace(RUN, maskRun)
    .replace(QUOTED, maskQuoted);
}

/** A name (a key, a variable) as it may be shown: whole, or not at all when it could be a secret itself. */
export function maskName(name: string): string {
  const plain = /^[\w.@$:/*|-]{1,48}$/.test(name) && redact(name) === name;
  const random = name.split(/[_.@:/*|$-]/).some(part => part.length >= 12 && isMixed(part));
  return plain && !random ? name : HIDDEN;
}

/** The line each offset of a text is on; asked in the order of the text, it reads it once. */
export function lineCounter(text: string): (offset: number) => number {
  let seen = 0;
  let line = 1;
  return offset => {
    if (offset < seen) [seen, line] = [0, 1];
    for (let at = text.indexOf('\n', seen); at >= 0 && at < offset; at = text.indexOf('\n', at + 1)) line += 1;
    seen = offset;
    return line;
  };
}

export const cut = (text: string): string => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}${CUT}` : text);

/** Which lines belong to a PEM block, the lines that open and close it too; a block left open goes to the end. */
export function pemLines(lines: readonly string[]): boolean[] {
  let inside = false;
  return lines.map(line => {
    const begins = line.includes('-----BEGIN');
    const hidden = inside || begins;
    inside = hidden && !line.includes('-----END');
    return hidden;
  });
}

/** The lines of a script as they may be shown, each at its own place. The whole file goes in, so that a block is seen whole. */
export function maskScript(content: string): string[] {
  const lines = content.split(/\r?\n/);
  const pem = pemLines(lines);
  return lines.map((line, i) => {
    if (pem[i]) return HIDDEN;
    const masked = maskText(line);
    return cut(SPEAKS_OF_SECRETS.test(line) ? masked.replace(ANY_QUOTED, `$1${HIDDEN}$1`) : masked);
  });
}

/** One entry for each line of a script that is not blank, with no text: a script leaves none behind. */
export function scriptEntries(content: string, hash: Hash): SetupEntry[] {
  return content.split(/\r?\n/).flatMap((line, i) => (line.trim() ? [{ h: hash(line.trimEnd()), n: i + 1 }] : []));
}
