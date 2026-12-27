// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Takes the secrets out of a text of an agent setup before it is shown or kept.
// It goes further than redact(): here nobody cut the text first, and a value
// that only looks like a secret is better hidden than saved.
import { redact } from '../activity/redact';
import type { SetupEntry } from './compare';
import { operatorsOf } from './operators';

/** A keyed fingerprint of an original text: the only trace of it that may be kept. */
export type Hash = (original: string) => string;

export const HIDDEN = '••••';
/** Far above a hook's command: what is added at the end of one must be seen. */
const MAX_TEXT = 4000;
const CUT = '… (the rest is not shown: open the file)';

const BEGIN = /-----BEGIN[A-Z0-9 ]{0,40}-----/g;
const END = /-----END[A-Z0-9 ]{0,40}-----/;
/** What reads as the body of a key after its marker: its long lines, a short last one, its headers. A command does not. */
const KEY_BODY = [/\s|\\[rn]/y, /[A-Za-z0-9+/=]{16,}/y, /[A-Za-z0-9+/]+=+/y, /[A-Za-z0-9+/]+(?=(?:\s|\\[rn]|["'+,;)]){0,20}-----END)/y, /(?=[a-z0-9+/]*[A-Z])[A-Za-z0-9+/]+(?![ \t]*[^\s"'\\-])/y, /[A-Z][A-Za-z-]*: [\w,-]+/y, /-----END[A-Z0-9 ]{0,40}-----/y];
/** What may follow the marker on a line that opens a block: more of the key, and what closes a text. */
const AFTER_MARKER = /^[A-Za-z0-9+/=\\"'`,;)]*$/;
const KEY_WORD = /^[A-Za-z0-9+/=]*$/;
/** What a short line of a key has and the name of a command seldom does. */
const KEY_DATA = /^$|[A-Z=+]|.{16}/;
/** A secret quoted as \"...\" or '\''...'\'' inside a quoted text, where redact() would take the backslash for the value. */
const ESCAPED_ASSIGNMENT = /((?:password|passwd|pwd|token|secret)["']?[ \t]?[=: ][ \t]?)(\\"|'\\'')(?:(?!\2)[^\n])*\2/gi;
/** What a secret in quotes comes after, where redact() looks for a plain word: its name, for one as $'...'; Bearer, -p or -u name:. */
const BEFORE_QUOTED = [/(?:password|passwd|pwd|token|secret)["']?[ \t]?[=: ][ \t]?(?=\$)/gi, /bearer[ \t]|(?<!\S)-p/gi, /(?<!\S)-u[ \t]?[^\s:"']+:/g];
const QUOTED_VALUE = /\$?(["'])(?:\\.|(?!\1)[^\\\n])+\1/y;
/** A program written as a path: its name may be long. */
const PROGRAM_PATH = /^[ \t]*(?:\.{0,2}|~|\$\w+)\/[\w./-]*/;
const KEY_HEADER = /^[A-Z][A-Za-z-]*: [\w,-]+$/;
const PUNCTUATION = /^[+,;)\\]+$/;
const ADDRESS = /\b[a-z][a-z0-9+.-]{0,30}:\/\/\S+/gi;
/** A command glued to an address: a `;` before name=value is part of it. */
const GLUED = /\||&&|;(?![\w.-]*=)|`|\$\(/;
/** What closes around an address and is not part of it. */
const CLOSING = new Set(['"', "'", '`', ')', ']', '}', ';', ',']);
const ASSIGNED_NAME = /(?<!\w)[A-Z_][A-Z0-9_]*=/g;
/** The pieces a shell writes a value in: quotes, $( ) and backticks are part of it, closed or not. */
const VALUE_PIECES = [/"(?:\\.|[^"\\])*"?/y, /'[^']*'?/y, /\$\([^)]*\)?/y, /`[^`]*`?/y, /\\./y, /[^\s"'`\\;&|<>()$]+/y, /\$/y];
/** A password by its name, in any case, as a connection string writes it too (Pwd=); then what it is given. */
const PASSWORD = /(?:password|passwd|pwd)["']?[ \t]?(?:=|:(?=[ \t"']))[ \t]?/gi;
const PASSWORD_VALUES = [/"[^"]*"|'[^']*'/y, /\$\([^()]*\)|[^\s"';]+/y];
const EXPANDED = /^["']?\$(?:\w+|\{\w+}|\([^()]*\))["']?$/;
const UUID = /\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/gi;
/** The shape of a cloud secret key, which its slashes cut into harmless-looking pieces. */
const SLASHED_KEY = /(?<![\w+/=])[A-Za-z0-9+/]{40}(?![\w+/=])/g;
const DASHED_RUN = /[\w+=-]{20,}/g;
const RUN = /[\w+=]{12,}/g;
const QUOTED = /(["'`])(?:(?!\1)[^\s/]){16,}\1/g;
/** A line of a script that speaks of a secret: every text it quotes is taken for one. */
const SPEAKS_OF_SECRETS = /token|secret|passw|passphrase|pwd|api[_-]?key|private[_-]?key|credential|authorization|bearer|cookie/i;
const ANY_QUOTED = /(["'`])(?:\\.|(?!\1)[^\\])+\1/g;
/** The same in code between single quotes, where a quote is written '\''. */
const ESCAPED_QUOTED = /'\\''(?:(?!'\\'')[\s\S])+'\\''/g;

/** A variable by its name, quoted: not a value. */
const VARIABLE = /^.\$\{?[A-Za-z_]\w*}?.$/;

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
  const glued = GLUED.exec(match)?.index ?? end;
  end = Math.min(end, glued);
  while (CLOSING.has(match.charAt(end - 1))) end -= 1;
  const host = hostOf(match.slice(0, end));
  return (host === null ? HIDDEN : `${host}/…`) + match.slice(end);
}

/** Where the run of pieces that starts at `from` ends; each piece is a sticky expression. */
export function endOfPieces(text: string, from: number, pieces: readonly RegExp[]): number {
  let at = from;
  for (;;) {
    const next = pieces.find((piece) => {
      piece.lastIndex = at;
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
      return piece.test(text);
    });
    if (!next) return at;
    at = next.lastIndex;
  }
}

/** `text` with the value after each name `names` finds hidden, up to where `endOf` says it ends; `inside` a value already hidden. */
function hideAfter(text: string, names: RegExp, endOf: (from: number, inside: boolean) => number | undefined): string {
  let out = '';
  let done = 0;
  for (const { index, 0: name } of text.matchAll(names)) {
    const from = index + name.length;
    const end = endOf(from, index < done);
    if (end === undefined) continue;
    out += text.slice(done, from) + HIDDEN;
    done = end;
  }
  return out + text.slice(done);
}

/** Where the value of these pieces that starts at `from` ends, if there is one. */
function valueEnd(text: string, from: number, pieces: readonly RegExp[]): number | undefined {
  const end = endOfPieces(text, from, pieces);
  return end === from ? undefined : end;
}

/** NAME=value, whatever the value, becomes NAME=••••. A name inside a value already hidden goes with it. */
const maskAssignments = (text: string): string => hideAfter(text, ASSIGNED_NAME, (from, inside) => (inside ? undefined : valueEnd(text, from, VALUE_PIECES)));

/** The quoted value after each place that `before` finds. */
const maskQuotedAfter = (text: string, before: RegExp): string => hideAfter(text, before, (from) => valueEnd(text, from, [QUOTED_VALUE]));

/** Unlike a shell, a connection string does not end a value at & or |. */
const maskPasswords = (text: string): string =>
  hideAfter(text, PASSWORD, (from, inside) => {
    const value = PASSWORD_VALUES.map((piece) => {
      piece.lastIndex = from;
      return piece.exec(text)?.[0];
    }).find((found) => found !== undefined);
    return inside || value === undefined || EXPANDED.test(value) ? undefined : from + value.length;
  });

const maskRun = (run: string): string => {
  // The name of an assignment already masked stays.
  if (/^[A-Z_][A-Z0-9_]*=$/.test(run)) return run;
  return run.length >= 24 || isMixed(run) ? HIDDEN : run;
};

// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
const maskQuoted = (quoted: string, quote: string): string => (VARIABLE.test(quoted) ? quoted : `${quote}${HIDDEN}${quote}`);

const maskRandom = (run: string): string => (isRandom(run) ? HIDDEN : run);

/** maskRun over a whole text, but the program a command starts with keeps its name, unless it looks generated. */
function maskRuns(text: string, command: boolean): string {
  const program = command ? (PROGRAM_PATH.exec(text)?.[0] ?? '') : '';
  const kept = isRandom(program) ? 0 : program.length;
  return text.replace(RUN, (run: string, at: number) => (at < kept ? run : maskRun(run)));
}

/** A text that is a value as it stands, not code: what is found in it may take all that follows. */
export function maskLiteral(text: string, command = false): string {
  // redact() has a mark of its own: one is enough here.
  const plain = maskKeys(text).replace(ADDRESS, maskAddress).replace(ESCAPED_ASSIGNMENT, `$1${HIDDEN}`);
  const placed = redact(BEFORE_QUOTED.reduce(maskQuotedAfter, plain)).replaceAll('***', HIDDEN);
  const known = maskAssignments(maskPasswords(placed)).replace(UUID, HIDDEN).replace(SLASHED_KEY, maskRandom).replace(DASHED_RUN, maskRandom);
  return maskRuns(known, command).replace(QUOTED, maskQuoted);
}

/** Each key from its marker to where its body stops. */
function maskKeys(text: string): string {
  let out = '';
  let done = 0;
  for (const { index, 0: marker } of text.matchAll(BEGIN)) {
    const body = text.slice(index, endOfPieces(text, index + marker.length, KEY_BODY)).trimEnd();
    out += text.slice(done, index) + HIDDEN;
    done = index + body.length;
  }
  return out + text.slice(done);
}

/**
 * Code: each command is masked by itself, so that nothing that is hidden can take another command with it.
 * A secret holds an operator only where a shell would not read one.
 */
export function maskText(text: string, also: (masked: string) => string = (masked) => masked): string {
  let out = '';
  let done = 0;
  // A key is several lines: it goes before the lines are parted.
  const code = maskKeys(text);
  for (const [at, operator] of operatorsOf(code)) {
    out += also(maskLiteral(code.slice(done, at), true)) + operator;
    done = at + operator.length;
  }
  return out + also(maskLiteral(code.slice(done), true));
}

/** A name (a key, a variable) as it may be shown: whole, or not at all when it could be a secret itself. */
export function maskName(name: string): string {
  const plain = /^[\w.@$:/*|-]{1,48}$/.test(name) && redact(name) === name;
  const random = name.split(/[_.@:/*|$-]/).some((part) => part.length >= 12 && isMixed(part));
  return plain && !random ? name : HIDDEN;
}

/** The line each offset of a text is on; asked in the order of the text, it reads it once. */
export function lineCounter(text: string): (offset: number) => number {
  let seen = 0;
  let line = 1;
  return (offset) => {
    if (offset < seen) [seen, line] = [0, 1];
    for (let at = text.indexOf('\n', seen); at >= 0 && at < offset; at = text.indexOf('\n', at + 1)) line += 1;
    seen = offset;
    return line;
  };
}

export const cut = (text: string): string => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}${CUT}` : text);

const wordsOf = (line: string): string[] =>
  line
    .replace(/\\[rn]|["'`]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** A line of a key's body, its end marker or not beside it; `closed` when the next line has the marker. */
function isKeyBody(line: string, closed: boolean): boolean {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
  if (KEY_HEADER.test(line.trim())) return true;
  const [first = '', ...rest] = wordsOf(line.replace(END, ' '));
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
  const data = closed || END.test(line) || KEY_DATA.test(first);
  return data && KEY_WORD.test(first) && rest.every((word) => PUNCTUATION.test(word));
}

/** A marker with nothing but punctuation around it. */
function isMarker(line: string): boolean {
  const around = line.replace(BEGIN, ' ').replace(END, ' ');
  return around !== line && wordsOf(around).every((word) => PUNCTUATION.test(word));
}

function opensKey(line: string): boolean {
  const marker = [...line.matchAll(BEGIN)].at(-1);
  return marker !== undefined && AFTER_MARKER.test(line.slice(marker.index + marker[0].length).trim());
}

/** The lines that are the body of a key, or a marker alone; a line with code on it is left to maskText. */
export function pemLines(lines: readonly string[]): boolean[] {
  let inside = false;
  return lines.map((line, i) => {
    const body = inside && isKeyBody(line, END.test(lines[i + 1] ?? ''));
    const hidden = body || isMarker(line);
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
    inside = opensKey(line) || (body && !END.test(line));
    return hidden;
  });
}

/** The lines of a script as they may be shown, each at its own place. */
export function maskScript(content: string): string[] {
  const lines = content.split(/\r?\n/);
  const pem = pemLines(lines);
  return lines.map((line, i) => {
    if (pem[i]) return HIDDEN;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
    const quoted = SPEAKS_OF_SECRETS.test(line) ? (masked: string): string => masked.replace(ESCAPED_QUOTED, `'\\''${HIDDEN}'\\''`).replace(ANY_QUOTED, `$1${HIDDEN}$1`) : undefined;
    return cut(maskText(line, quoted));
  });
}

/** One entry for each line of a script that is not blank, with no text: a script leaves none behind. */
export function scriptEntries(content: string, hash: Hash): SetupEntry[] {
  return content.split(/\r?\n/).flatMap((line, i) => (line.trim() ? [{ h: hash(line.trimEnd()), n: i + 1 }] : []));
}
