// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is wrong in a dotenv (.env) file, which has no official grammar: this follows what dotenv, python-dotenv and
// Docker Compose agree on:
//
//   # a comment                      KEY=value            export KEY=value
//   KEY="double quoted, \n escapes"  KEY='single, literal' KEY=`backticks`
//   KEY=plain value # a comment      ${NAME}, ${NAME:-default} and $NAME in a value
//
// A quoted value may span lines. Which files are dotenv files is in code-languages.ts. No DOM, no Node.

/** A problem of a text: half-open offsets. */
interface TextProblem {
  from: number;
  to: number;
  severity: 'error' | 'warning';
  message: string;
  source: string;
}

const KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const QUOTE_NAMES: Record<string, string> = { '"': 'double quote', "'": 'single quote', '`': 'backtick' };

const isBlank = (ch: string | undefined): boolean => ch === ' ' || ch === '\t';

// ── Errors ───────────────────────────────────────────────────────────

/** A .env text being read for its problems. */
interface Scan {
  readonly text: string;
  readonly add: (from: number, to: number, message: string, severity?: TextProblem['severity']) => void;
  /** The line of an offset; only asked for offsets that grow, so the lines are counted once. */
  readonly lineOf: (offset: number) => number;
  readonly seen: Map<string, number>; // name → the line that set it first
}

function lineCounter(text: string): (offset: number) => number {
  let lineNo = 1;
  let counted = 0;
  return (offset) => {
    for (; counted < offset; counted++) if (text.charCodeAt(counted) === 10) lineNo++;
    return lineNo;
  };
}

/** A "${" in text[from, to) with no "}" after it. */
function unclosedInterpolation({ text, add }: Scan, from: number, to: number): void {
  const part = text.slice(from, to);
  for (let at = part.indexOf('${'); at >= 0; at = part.indexOf('${', at + 2)) {
    if (part.indexOf('}', at + 2) < 0) {
      add(from + at, to, 'Unclosed ${');
      return;
    }
  }
}

/** Where `from` ends once its trailing blanks are left out. */
function withoutTrailingBlanks(text: string, from: number, to: number): number {
  let last = to;
  while (last > from && isBlank(text[last - 1])) last--;
  return last;
}

/** Past the blanks at `from`, before `to`. */
function skipBlanks(text: string, from: number, to: number): number {
  let at = from;
  while (at < to && isBlank(text[at])) at++;
  return at;
}

/** A line with no "=" after its name: a name without a value, or not an entry at all. */
function notAnAssignment({ text, add }: Scan, key: { name: string; from: number; to: number }, eq: number, end: number): void {
  if (eq >= end && KEY.test(key.name)) {
    add(key.from, key.to, `${key.name} has no value: write ${key.name}= for an empty one`, 'warning');
  } else {
    add(key.from, withoutTrailingBlanks(text, key.from, end), 'Expected KEY=value');
  }
}

function checkName(scan: Scan, key: { name: string; from: number; to: number }, eq: number): void {
  const { add, seen, lineOf } = scan;
  if (!key.name) {
    add(eq, eq + 1, 'Missing variable name before =');
  } else if (!KEY.test(key.name)) {
    add(key.from, key.to, `"${key.name}" is not a valid variable name`);
  } else if (seen.has(key.name)) {
    add(key.from, key.to, `${key.name} is already set on line ${seen.get(key.name)}`, 'warning');
  } else {
    seen.set(key.name, lineOf(key.from));
  }
}

/** The quote that closes the one at `open`, or -1. */
function closingQuote(text: string, open: number, quote: string): number {
  for (let c = open + 1; c < text.length; c++) {
    if (quote === '"' && text[c] === '\\') {
      c++;
      continue;
    }
    if (text[c] === quote) return c;
  }
  return -1;
}

/** Text after the closing quote on its line, where only a comment may be. */
function textAfterQuote({ text, add }: Scan, close: number, lineRest: number): void {
  let tail = lineRest;
  if (tail > close && text.charCodeAt(tail - 1) === 13) tail--;
  const t = skipBlanks(text, close + 1, tail);
  if (t < tail && text[t] !== '#') add(t, withoutTrailingBlanks(text, t, tail), 'Unexpected text after the closing quote');
}

/** A quoted value from `v` (it may span lines); where the next line starts. */
function quotedValue(scan: Scan, v: number, end: number, quote: string): number {
  const { text, add } = scan;
  const n = text.length;
  const close = closingQuote(text, v, quote);
  if (close < 0) {
    // Every reader takes the rest of the file as the value.
    add(v, end, `Unterminated ${QUOTE_NAMES[quote]}: the value never closes`);
    return n + 1;
  }
  if (quote !== "'") unclosedInterpolation(scan, v + 1, close);
  let rest = text.indexOf('\n', close);
  if (rest < 0) rest = n;
  textAfterQuote(scan, close, rest);
  return rest + 1;
}

/** The value after "=" at `eq`; where the next line starts. */
function valueOf(scan: Scan, eq: number, end: number, lineEnd: number): number {
  const { text } = scan;
  const v = skipBlanks(text, eq + 1, end);
  if (v >= end) return lineEnd + 1;

  const quote = text[v];
  if (quote === '"' || quote === "'" || quote === '`') return quotedValue(scan, v, end, quote);

  // A plain value ends at the line's end, or at a " #" that starts a comment.
  const comment = /[ \t]#/.exec(text.slice(v, end));
  unclosedInterpolation(scan, v, comment ? v + comment.index : end);
  return lineEnd + 1;
}

/** One entry whose text starts at `start` and whose line ends at `end`; where the next line starts. */
function entry(scan: Scan, start: number, end: number, lineEnd: number): number {
  const { text } = scan;
  let k = start;
  const keyword = /^export[ \t]+(?=[^=\s])/.exec(text.slice(start, end));
  if (keyword) k += keyword[0].length;
  let keyEnd = k;
  while (keyEnd < end && !/[\s=]/.test(text.charAt(keyEnd))) keyEnd++;
  const eq = skipBlanks(text, keyEnd, end);
  const key = { name: text.slice(k, keyEnd), from: k, to: keyEnd };

  if (eq >= end || text[eq] !== '=') {
    notAnAssignment(scan, key, eq, end);
    return lineEnd + 1;
  }
  checkName(scan, key, eq);
  return valueOf(scan, eq, end, lineEnd);
}

/**
 * The problems of a .env text as diagnostics ({ from, to, severity, message,
 * source }): errors for what no dotenv reader would take (a line that is not
 * KEY=value, a bad name, a quote that never closes, text after a closing
 * quote, a ${ that never closes) and warnings for what it does take but is
 * probably a slip (a name set twice, a name without a value).
 */
function envDiagnostics(text: string): TextProblem[] {
  const out: TextProblem[] = [];
  const n = text.length;
  const add: Scan['add'] = (from, to, message, severity = 'error') => {
    out.push({ from, to: Math.min(n, Math.max(to, from + 1)), severity, message, source: 'Env' });
  };
  const scan: Scan = { text, add, lineOf: lineCounter(text), seen: new Map<string, number>() };

  let pos = 0;
  while (pos <= n) {
    let lineEnd = text.indexOf('\n', pos);
    if (lineEnd < 0) lineEnd = n;
    let end = lineEnd;
    if (end > pos && text.charCodeAt(end - 1) === 13) end--;
    const start = skipBlanks(text, pos, end);
    pos = start < end && text[start] !== '#' ? entry(scan, start, end, lineEnd) : lineEnd + 1;
  }
  return out.sort((a, b) => a.from - b.from);
}

export type { TextProblem };
export { envDiagnostics, isBlank };
