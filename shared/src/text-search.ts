// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// text-search.js — the query of a search box (a VS Code-like find, in a file or
// across a folder) as a regular expression, the matches on one line or in a
// whole document, and the text that replaces a match.
//
// Used by the desktop's search worker and Files tab, the editor's find bar,
// and the phone app (@axiboard/shared): no DOM, no Node.
import { textOf } from './text-of';

type SearchOptions = {
  query: string;
  isRegex?: boolean;
  matchCase?: boolean;
  wholeWord?: boolean;
  /** Replace in the case of the matched text (VS Code's Preserve Case). */
  preserveCase?: boolean;
};

/** A match in a document: [from, to) as offsets in its text. */
type DocumentMatch = { from: number; to: number };

type LineMatch = { column: number; length: number; text: string };

const ESCAPE_RE = /[.*+?^${}()|[\]\\]/g;

function escapeRegExp(text: string): string {
  return textOf(text).replace(ESCAPE_RE, '\\$&');
}

// A word character for "Match Whole Word": \w and the Latin, Greek and
// Cyrillic letters (no Unicode mode, which would refuse patterns such as
// [\w-] that people type).
const WORD = '[\\w\\u00C0-\\u024F\\u0370-\\u03FF\\u0400-\\u04FF]';

/** The source of the pattern of a query: its text as it is for a regular expression, between word ends for a whole word. */
function patternOf(text: string, isRegex: boolean, wholeWord: boolean): string {
  const source = isRegex ? text : escapeRegExp(text);
  return wholeWord ? `(?<!${WORD})(?:${source})(?!${WORD})` : source;
}

/**
 * A global RegExp for { query, isRegex, matchCase, wholeWord }, or throws
 * an Error whose message says what is wrong with the pattern.
 */
function buildSearchRegExp({ query, isRegex = false, matchCase = false, wholeWord = false }: Partial<SearchOptions> = {}): RegExp {
  const text = textOf(query || '');
  if (!text) throw new Error('Type something to search for');
  const source = patternOf(text, isRegex, wholeWord);
  try {
    // eslint-disable-next-line security/detect-non-literal-regexp -- the pattern the user searches their own text for: making it one is what this does
    return new RegExp(source, `g${matchCase ? '' : 'i'}`);
  } catch (err) {
    // What the engine threw, without its name and its own start.
    throw new Error(`Invalid regular expression: ${String(err).replace(/^SyntaxError: (?:Invalid regular expression: )?/, '')}`, { cause: err });
  }
}

/** `regex` with other flags. */
function withFlags(regex: RegExp, flags: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- the source of a RegExp that is already made
  return new RegExp(regex.source, flags);
}

/**
 * Matches of `regex` (from buildSearchRegExp) in one line of text, as
 * [{ column, length, text }] with UTF-16 columns. Empty matches are skipped
 * (a pattern like `a*` would otherwise match between every character).
 */
function matchesInLine(regex: RegExp, line: string, limit = Infinity): LineMatch[] {
  const out: LineMatch[] = [];
  regex.lastIndex = 0;
  let m: RegExpExecArray | null;
  while (out.length < limit && (m = regex.exec(line)) !== null) {
    if (m[0].length === 0) {
      regex.lastIndex = m.index + (Number(line.codePointAt(m.index)) > 0xffff ? 2 : 1);
      if (regex.lastIndex > line.length) break;
      continue;
    }
    out.push({ column: m.index, length: m[0].length, text: m[0] });
  }
  regex.lastIndex = 0;
  return out;
}

/**
 * What replaces `matchText` (one match of the query): the replace text as
 * typed, or with $1, $<name>, $& expanded when the query is a regular
 * expression. `context` is the whole line and the match's column, so
 * lookbehinds and anchors see the same text they matched in.
 */
function replacementFor(options: SearchOptions, matchText: string, replace: string | null | undefined, context: { line: string; column: number } | null = null): string {
  const cased = (value: string) => (options.preserveCase ? preserveCase(matchText, value) : value);
  const text = textOf(replace ?? '');
  if (!options.isRegex) return cased(text);
  const regex = buildSearchRegExp(options);
  if (context && typeof context.line === 'string' && Number.isInteger(context.column)) {
    const sticky = withFlags(regex, regex.flags.replace('g', '') + 'y');
    sticky.lastIndex = context.column;
    const m = sticky.exec(context.line);
    if (m && m[0] === matchText) return cased(expandReplacement(text, m));
  }
  const single = withFlags(regex, regex.flags.replace('g', ''));
  const m = single.exec(matchText);
  return cased(m ? expandReplacement(text, m) : text);
}

// ── A whole document (an editor's find bar, on the desktop and the phone) ──

const MATCH_LIMIT = 20000;

/** The query as a regular expression for a whole document: ^ and $ at every line, as VS Code. */
function documentRegExp(options: SearchOptions): RegExp {
  const regex = buildSearchRegExp(options);
  return withFlags(regex, `${regex.flags}m`);
}

/** Adds to `into.out`, until it holds `into.limit`, the matches of `regex` between `from` and `to`. */
function matchesInRange(text: string, regex: RegExp, { from, to }: DocumentMatch, { out, limit }: { out: DocumentMatch[]; limit: number }): void {
  regex.lastIndex = from;
  let m: RegExpExecArray | null;
  while (out.length < limit && (m = regex.exec(text)) !== null) {
    if (m.index >= to) break;
    if (m[0].length === 0) {
      regex.lastIndex = m.index + 1;
      if (regex.lastIndex > text.length) break;
      continue;
    }
    if (m.index + m[0].length <= to) out.push({ from: m.index, to: m.index + m[0].length });
  }
}

/**
 * The matches of `regex` (global) in `text`, as [{ from, to }]: inside the
 * ranges of `scope` when it is given (Find in Selection), at most `limit`.
 * Empty matches are skipped. The regex sees the whole text, so lookbehinds
 * and ^ work at a scope's edges as they do elsewhere.
 */
function findAllMatches(text: string, regex: RegExp, scope: DocumentMatch[] | null = null, limit = MATCH_LIMIT): DocumentMatch[] {
  const out: DocumentMatch[] = [];
  const ranges = scope && scope.length ? scope : [{ from: 0, to: text.length }];
  for (const { from, to } of ranges) {
    matchesInRange(text, regex, { from, to }, { out, limit });
    if (out.length >= limit) break;
  }
  regex.lastIndex = 0;
  return out;
}

/** The index of the first match that ends after `pos`. */
function firstMatchAfter(matches: DocumentMatch[], pos: number): number {
  let lo = 0;
  let hi = matches.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const match = matches.at(mid);
    if (match && match.to <= pos) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Where to go from the selection [from, to]: the first match that starts at
 * or after `to` (direction 1), or the last that starts before `from` (-1),
 * round the end of the document.
 */
function nextMatchIndex(matches: DocumentMatch[], from: number, to: number, direction: number): number {
  if (!matches.length) return -1;
  if (direction > 0) {
    const idx = matches.findIndex((m: DocumentMatch) => m.from >= to && !(m.from === from && m.to === to));
    return idx < 0 ? 0 : idx;
  }
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches.at(i);
    if (match && match.from < from) return i;
  }
  return matches.length - 1;
}

/**
 * What replaces `at.match` ({ from, to }) of `at.text`: `replace` with the groups of
 * the regular expression `regex` matched there ($1, \u …), in the match's case
 * when `options.preserveCase`.
 */
function documentReplacement(regex: RegExp, options: SearchOptions, at: { text: string; match: DocumentMatch }, replace: string | null | undefined): string {
  let replacement = textOf(replace ?? '');
  if (options.isRegex) {
    const sticky = withFlags(regex, `${regex.flags.replace('g', '')}y`);
    sticky.lastIndex = at.match.from;
    const m = sticky.exec(at.text);
    if (m) replacement = expandReplacement(replacement, m);
  }
  return options.preserveCase ? preserveCase(at.text.slice(at.match.from, at.match.to), replacement) : replacement;
}

const GROUP_TOKEN = /^\$(\$|&|`|'|\d{1,2}|<([^>]*)>)/;

const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['\\', '\\'],
  ['n', '\n'],
  ['t', '\t'],
]);

/** `$12` is group 12 when the match has it, else group 1 followed by a 2; null when the match has neither. */
function numberedPiece(sign: string, m: RegExpExecArray): { piece: string; rest: string } | null {
  if (sign.length === 2 && Number(sign) < m.length) return { piece: m[Number(sign)] ?? '', rest: '' };
  if (Number(sign[0]) > 0 && Number(sign[0]) < m.length) return { piece: m[Number(sign[0])] ?? '', rest: sign.slice(1) };
  return null;
}

/** What a group's sign ($&, $1, $<name>) stands for in a match, and what is left of the sign after it; null when the match has no such group. */
function groupPiece(sign: string, name: string | undefined, m: RegExpExecArray): { piece: string; rest: string } | null {
  if (sign === '&') return { piece: m[0], rest: '' };
  if (name !== undefined) return m.groups && Object.hasOwn(m.groups, name) ? { piece: m.groups[name] ?? '', rest: '' } : null;
  return numberedPiece(sign, m);
}

/** A part of a replacement text, `length` characters of it: a text as it is, a change of case, or a group of the match. */
type Part = { length: number; text: string } | { length: number; caseOp: string } | { length: number; group: { piece: string; rest: string } };

/** The part a backslash at `i` starts; null for one that is only itself. */
function escapePart(replace: string, i: number): Part | null {
  if (i + 1 >= replace.length) return null;
  const next = replace.charAt(i + 1);
  const literal = ESCAPES.get(next);
  if (literal !== undefined) return { length: 2, text: literal };
  return next === 'u' || next === 'l' || next === 'U' || next === 'L' ? { length: 2, caseOp: next } : null;
}

/** The part a $ at `i` starts; null for one that is only itself. */
function dollarPart(replace: string, i: number, m: RegExpExecArray): Part | null {
  const found = GROUP_TOKEN.exec(replace.slice(i));
  if (!found) return null;
  const [whole, sign = '', name] = found;
  const { length } = whole;
  if (sign === '$') return { length, text: '$' };
  if (sign === '`' || sign === "'") return { length, text: whole };
  const group = groupPiece(sign, name, m);
  return group ? { length, group } : { length, text: whole };
}

function partAt(replace: string, i: number, m: RegExpExecArray): Part {
  const c = String(replace[i]);
  const alone = { length: 1, text: c };
  if (c === '\\') return escapePart(replace, i) ?? alone;
  if (c === '$') return dollarPart(replace, i, m) ?? alone;
  return alone;
}

/**
 * `replace` with what a regular expression's match `m` gives it, as VS Code
 * does: $$, $&, $1…$99 and $<name> as String.prototype.replace takes them;
 * \n a new line, \t a tab, \\ a backslash; and \u, \l (the next character
 * upper or lower case) and \U, \L (all of it) before a group: "\U$1".
 */
function expandReplacement(replace: string, m: RegExpExecArray): string {
  let out = '';
  let caseOps: string[] = [];
  let i = 0;
  while (i < replace.length) {
    const part = partAt(replace, i, m);
    i += part.length;
    if ('caseOp' in part) caseOps.push(part.caseOp);
    else if ('group' in part) {
      out += applyCaseOps(part.group.piece, caseOps) + part.group.rest;
      caseOps = [];
    } else out += part.text;
  }
  return out;
}

/** `ch` in the case an operation asks for, or as it is for none. */
function inCase(ch: string, op: string | undefined): string {
  if (op === 'u' || op === 'U') return ch.toUpperCase();
  return op === 'l' || op === 'L' ? ch.toLowerCase() : ch;
}

/** `text` with \u \l (one character each) and \U \L (the rest of it) applied in order. */
function applyCaseOps(text: string, ops: string[]): string {
  if (!ops.length) return text;
  let out = '';
  let all = '';
  let op = 0;
  for (const ch of text) {
    if (all) {
      out += inCase(ch, all);
      continue;
    }
    const next = op < ops.length ? ops[op++] : '';
    if (next === 'U' || next === 'L') all = next;
    out += inCase(ch, next);
  }
  return out;
}

const isUpperCase = (text: string): boolean => text.toUpperCase() === text && text.toLowerCase() !== text;
const isLowerCase = (text: string): boolean => text.toLowerCase() === text && text.toUpperCase() !== text;

/** `text` in the case of `match`: all of it upper or lower case, else its first letter's. */
function inCaseOf(match: string, text: string): string {
  if (isUpperCase(match)) return text.toUpperCase();
  if (isLowerCase(match)) return text.toLowerCase();
  const first = match.charAt(0);
  if (isUpperCase(first)) return text.charAt(0).toUpperCase() + text.slice(1);
  return isLowerCase(first) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** The one of - and _ that joins both names in the same number of parts, when the other does not; else null. */
function joinOf(match: string, text: string): '-' | '_' | null {
  const hyphens = sameParts(match, text, '-');
  if (hyphens === sameParts(match, text, '_')) return null;
  return hyphens ? '-' : '_';
}

/**
 * `replacement` written in the case of `matched`, as VS Code's Preserve
 * Case: all upper or all lower case, a capital first letter, or the same
 * for each part of a name joined by - or _ ("foo-bar" → "Baz-Qux" for
 * "Foo-Bar").
 */
function preserveCase(matched: string | null | undefined, replacement: string | null | undefined): string {
  const match = textOf(matched ?? '');
  const text = textOf(replacement ?? '');
  if (!match || !text) return text;
  const sep = joinOf(match, text);
  if (!sep) return inCaseOf(match, text);
  const parts = match.split(sep);
  return text
    .split(sep)
    .map((part, i) => preserveCase(parts.slice(i, i + 1).join(''), part))
    .join(sep);
}

function sameParts(match: string, text: string, sep: string): boolean {
  return match.includes(sep) && text.includes(sep) && match.split(sep).length === text.split(sep).length;
}

/**
 * A list of globs as typed in "files to include / exclude" ("src, *.ts,
 * docs/**"), as one test of a relative path ('/' separators). A glob without
 * a slash matches a name at any depth, and a folder matches what is in it.
 * Returns null for an empty list.
 */
function globListMatcher(list: string): ((relPath: string) => boolean) | null {
  const globs = splitGlobList(textOf(list || ''))
    .map((s) => s.trim())
    .filter(Boolean);
  if (!globs.length) return null;
  const tests = globs.map((glob) => {
    let g = glob.replace(/\\/g, '/').replace(/^\.\//, '');
    const anchored = g.startsWith('/') || g.slice(0, -1).includes('/');
    g = withoutOuterSlashes(g);
    const body = globToRegExpSource(g);
    const prefix = anchored ? '^' : '^(?:.*/)?';
    // eslint-disable-next-line security/detect-non-literal-regexp -- the glob the user typed, as a pattern: its own characters are escaped, its classes are theirs
    return new RegExp(`${prefix}${body}(?:/.*)?$`);
  });
  return (relPath: string) => tests.some((re) => re.test(relPath));
}

/** A glob without the slashes around it (cut by hand: a pattern anchored at the end takes quadratic time). */
function withoutOuterSlashes(glob: string): string {
  let start = 0;
  while (glob[start] === '/') start++;
  let end = glob.length;
  while (end > start && glob[end - 1] === '/') end--;
  return glob.slice(start, end);
}

/** Split at the commas that are not inside {…}, so "*.{js,ts}, docs" is two globs. */
function splitGlobList(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}' && depth > 0) depth -= 1;
    else if (text[i] === ',' && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}

/** What a part of a glob is as a pattern, and where the reading goes on. */
type GlobPart = [source: string, next: number];

/** "*" at `i`; "**\/" is any number of folders, a lone "**" anything at all. */
function starAt(glob: string, i: number): GlobPart {
  if (glob[i + 1] !== '*') return ['[^/]*', i + 1];
  return glob[i + 2] === '/' ? ['(?:.*/)?', i + 3] : ['.*', i + 2];
}

/** "{a,b}" at `i`, or a "{" that nothing closes. */
function bracesAt(glob: string, i: number): GlobPart {
  const end = glob.indexOf('}', i);
  if (end < 0) return ['\\{', i + 1];
  const parts = glob
    .slice(i + 1, end)
    .split(',')
    .map(globToRegExpSource);
  return [`(?:${parts.join('|')})`, end + 1];
}

/** "[abc]" or "[!abc]" at `i`, or a "[" that nothing closes. */
function classAt(glob: string, i: number): GlobPart {
  const end = glob.indexOf(']', i + 1);
  if (end < 0) return ['\\[', i + 1];
  let set = glob.slice(i + 1, end).replace(/\\/g, '\\\\');
  if (set.startsWith('!')) set = '^' + set.slice(1);
  return [`[${set}]`, end + 1];
}

function globPartAt(glob: string, i: number): GlobPart {
  const c = glob.charAt(i);
  if (c === '*') return starAt(glob, i);
  if (c === '?') return ['[^/]', i + 1];
  if (c === '{') return bracesAt(glob, i);
  return c === '[' ? classAt(glob, i) : [escapeRegExp(c), i + 1];
}

function globToRegExpSource(glob: string): string {
  let out = '';
  let i = 0;
  while (i < glob.length) {
    const [source, next] = globPartAt(glob, i);
    out += source;
    i = next;
  }
  return out;
}

export type { SearchOptions, DocumentMatch, LineMatch };
export { escapeRegExp, buildSearchRegExp, matchesInLine, replacementFor, expandReplacement, preserveCase, globListMatcher, MATCH_LIMIT, documentRegExp, findAllMatches, firstMatchAfter, nextMatchIndex, documentReplacement };
