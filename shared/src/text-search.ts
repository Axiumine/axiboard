// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// text-search.js — the query of a search box (a VS Code-like find, in a file or
// across a folder) as a regular expression, the matches on one line or in a
// whole document, and the text that replaces a match.
//
// Used by the desktop's search worker and Files tab, the editor's find bar,
// and the phone app (@axiboard/shared): no DOM, no Node.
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
  return String(text).replace(ESCAPE_RE, '\\$&');
}

// A word character for "Match Whole Word": \w and the Latin, Greek and
// Cyrillic letters (no Unicode mode, which would refuse patterns such as
// [\w-] that people type).
const WORD = '[\\w\\u00C0-\\u024F\\u0370-\\u03FF\\u0400-\\u04FF]';

/**
 * A global RegExp for { query, isRegex, matchCase, wholeWord }, or throws
 * an Error whose message says what is wrong with the pattern.
 */
function buildSearchRegExp({ query, isRegex = false, matchCase = false, wholeWord = false }: Partial<SearchOptions> = {}): RegExp {
  const text = String(query || '');
  if (!text) throw new Error('Type something to search for');
  let source = isRegex ? text : escapeRegExp(text);
  if (wholeWord) source = `(?<!${WORD})(?:${source})(?!${WORD})`;
  try {
    return new RegExp(source, `g${matchCase ? '' : 'i'}`);
  } catch (err) {
    // What the engine threw, without its name and its own start.
    throw new Error(`Invalid regular expression: ${String(err).replace(/^SyntaxError: (?:Invalid regular expression: )?/, '')}`);
  }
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
function replacementFor(options: SearchOptions, matchText: string, replace: string, context: { line: string; column: number } | null = null): string {
  const cased = (value: string) => (options.preserveCase ? preserveCase(matchText, value) : value);
  const text = String(replace ?? '');
  if (!options.isRegex) return cased(text);
  const regex = buildSearchRegExp(options);
  if (context && typeof context.line === 'string' && Number.isInteger(context.column)) {
    const sticky = new RegExp(regex.source, regex.flags.replace('g', '') + 'y');
    sticky.lastIndex = context.column;
    const m = sticky.exec(context.line);
    if (m && m[0] === matchText) return cased(expandReplacement(text, m));
  }
  const single = new RegExp(regex.source, regex.flags.replace('g', ''));
  const m = single.exec(matchText);
  return cased(m ? expandReplacement(text, m) : text);
}

// ── A whole document (an editor's find bar, on the desktop and the phone) ──

const MATCH_LIMIT = 20000;

/** The query as a regular expression for a whole document: ^ and $ at every line, as VS Code. */
function documentRegExp(options: SearchOptions): RegExp {
  const regex = buildSearchRegExp(options);
  return new RegExp(regex.source, `${regex.flags}m`);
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
function documentReplacement(regex: RegExp, options: SearchOptions, at: { text: string; match: DocumentMatch }, replace: string): string {
  let replacement = String(replace ?? '');
  if (options.isRegex) {
    const sticky = new RegExp(regex.source, `${regex.flags.replace('g', '')}y`);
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
function numberedPiece(token: string, m: RegExpExecArray): { piece: string; rest: string } | null {
  if (token.length === 2 && Number(token) < m.length) return { piece: m[Number(token)] ?? '', rest: '' };
  if (Number(token[0]) > 0 && Number(token[0]) < m.length) return { piece: m[Number(token[0])] ?? '', rest: token.slice(1) };
  return null;
}

/** What a group token ($&, $1, $<name>) stands for in a match, and what is left of the token after it; null when the match has no such group. */
function groupPiece(token: string, name: string | undefined, m: RegExpExecArray): { piece: string; rest: string } | null {
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- the sign after a $ in the user's replacement text, which is no secret
  if (token === '&') return { piece: m[0], rest: '' };
  if (name !== undefined) return m.groups && Object.hasOwn(m.groups, name) ? { piece: m.groups[name] ?? '', rest: '' } : null;
  return numberedPiece(token, m);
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
  for (let i = 0; i < replace.length; i += 1) {
    const c = String(replace[i]);
    if (c === '\\' && i + 1 < replace.length) {
      const next = replace.charAt(i + 1);
      const literal = ESCAPES.get(next);
      if (literal !== undefined) {
        out += literal;
        i += 1;
        continue;
      }
      if (next === 'u' || next === 'l' || next === 'U' || next === 'L') {
        caseOps.push(next);
        i += 1;
        continue;
      }
    }
    const group = c === '$' ? GROUP_TOKEN.exec(replace.slice(i)) : null;
    if (!group) {
      out += c;
      continue;
    }
    i += group[0].length - 1;
    const [whole, token = '', name] = group;
    // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- the sign after a $ in the user's replacement text, which is no secret
    if (token === '$') {
      out += '$';
      continue;
    }
    if (token === '`' || token === "'") {
      out += whole;
      continue;
    }
    const found = groupPiece(token, name, m);
    if (!found) {
      out += whole;
      continue;
    }
    out += applyCaseOps(found.piece, caseOps) + found.rest;
    caseOps = [];
  }
  return out;
}

/** `text` with \u \l (one character each) and \U \L (the rest of it) applied in order. */
function applyCaseOps(text: string, ops: string[]): string {
  if (!ops.length) return text;
  let out = '';
  let all = '';
  let op = 0;
  for (const ch of text) {
    if (all === 'U') {
      out += ch.toUpperCase();
      continue;
    }
    if (all === 'L') {
      out += ch.toLowerCase();
      continue;
    }
    const next = op < ops.length ? ops[op++] : '';
    if (next === 'U' || next === 'L') all = next;
    out += next === 'u' || next === 'U' ? ch.toUpperCase() : next === 'l' || next === 'L' ? ch.toLowerCase() : ch;
  }
  return out;
}

/**
 * `replacement` written in the case of `matched`, as VS Code's Preserve
 * Case: all upper or all lower case, a capital first letter, or the same
 * for each part of a name joined by - or _ ("foo-bar" → "Baz-Qux" for
 * "Foo-Bar").
 */
function preserveCase(matched: string, replacement: string): string {
  const match = String(matched ?? '');
  const text = String(replacement ?? '');
  if (!match || !text) return text;
  const hyphens = sameParts(match, text, '-');
  const underscores = sameParts(match, text, '_');
  if (hyphens !== underscores) {
    const sep = hyphens ? '-' : '_';
    const parts = match.split(sep);
    return text
      .split(sep)
      .map((part, i) => preserveCase(parts.slice(i, i + 1).join(''), part))
      .join(sep);
  }
  if (match.toUpperCase() === match && match.toLowerCase() !== match) return text.toUpperCase();
  if (match.toLowerCase() === match && match.toUpperCase() !== match) return text.toLowerCase();
  const first = match.charAt(0);
  if (first.toUpperCase() === first && first.toLowerCase() !== first) return text.charAt(0).toUpperCase() + text.slice(1);
  if (first.toLowerCase() === first && first.toUpperCase() !== first) return text.charAt(0).toLowerCase() + text.slice(1);
  return text;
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
  const globs = splitGlobList(String(list || ''))
    .map((s) => s.trim())
    .filter(Boolean);
  if (!globs.length) return null;
  const tests = globs.map((glob) => {
    let g = glob.replace(/\\/g, '/').replace(/^\.\//, '');
    const anchored = g.startsWith('/') || g.slice(0, -1).includes('/');
    g = g.replace(/^\/+/, '').replace(/\/+$/, '');
    const body = globToRegExpSource(g);
    const prefix = anchored ? '^' : '^(?:.*/)?';
    return new RegExp(`${prefix}${body}(?:/.*)?$`);
  });
  return (relPath: string) => tests.some((re) => re.test(relPath));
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

function globToRegExpSource(glob: string): string {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob.charAt(i);
    if (c === '*') {
      if (glob[i + 1] === '*') {
        // "**/" is any number of folders, a lone "**" anything at all.
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '{') {
      const end = glob.indexOf('}', i);
      if (end < 0) {
        out += '\\{';
        continue;
      }
      const parts = glob
        .slice(i + 1, end)
        .split(',')
        .map(globToRegExpSource);
      out += `(?:${parts.join('|')})`;
      i = end;
    } else if (c === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end < 0) {
        out += '\\[';
        continue;
      }
      let set = glob.slice(i + 1, end).replace(/\\/g, '\\\\');
      if (set.startsWith('!')) set = '^' + set.slice(1);
      out += `[${set}]`;
      i = end;
    } else out += escapeRegExp(c);
  }
  return out;
}

export type { SearchOptions, DocumentMatch, LineMatch };
export { escapeRegExp, buildSearchRegExp, matchesInLine, replacementFor, expandReplacement, preserveCase, globListMatcher, MATCH_LIMIT, documentRegExp, findAllMatches, firstMatchAfter, nextMatchIndex, documentReplacement };
