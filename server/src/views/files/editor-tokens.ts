// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Colours for the languages the terminal has no grammar for: comments, strings, numbers, keywords and names, read word
// by word. It is no parser: a text that looks like one of these inside another is coloured as it looks.
import type { LanguageName } from '@axiboard/shared/code-languages';
import type { Capture } from './editor-highlight';
import { commentsOf } from './editor-language';

interface Rules {
  readonly line?: string | undefined;
  readonly block?: readonly [string, string] | undefined;
  readonly quotes: string;
  readonly keywords: ReadonlySet<string>;
  /** `key: value` and `key = value` name their keys; `<tag attribute>` its tags. */
  readonly keys: boolean;
  readonly tags: boolean;
  readonly dashes: boolean;
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(' '));

const C_LIKE = words(
  'abstract as async await break case catch chan class const constexpr continue crate data debugger default defer delete do dyn else enum export extends extern final finally fn for from func function go goto if impl implements import in include instanceof interface internal is let match mod module mut namespace new object of open operator override package private protected pub public readonly ref return select self sizeof static struct super switch template this throw throws trait try type typedef typename union unsafe use using val var virtual void volatile when where while with yield',
);
const SCRIPT = words(
  'alias and as assert async await begin break case class continue def defp defmodule del do done elif else elsif end ensure esac except export fi finally for from function global if import in is lambda local module nonlocal not or pass raise require rescue return select then time trap try unless until when while with yield',
);
const SQL_WORDS = words(
  'add all alter and as asc between by case check column constraint create default delete desc distinct drop else end exists foreign from full group having in index inner insert into is join key left like limit not null offset on or order outer primary references return returning right select set table then union unique update values view when where with match merge',
);
const CONSTANTS = words('true false null nil none undefined True False None NULL TRUE FALSE NaN Infinity');

const KEYWORDS: ReadonlyMap<LanguageName, ReadonlySet<string>> = new Map<LanguageName, ReadonlySet<string>>([
  ...(['Python', 'Ruby', 'Shell', 'Elixir', 'Lua', 'Julia', 'R', 'PowerShell', 'Perl', 'Dockerfile'] as const).map((name) => [name, SCRIPT] as const),
  ...(['SQL', 'Cypher'] as const).map((name) => [name, SQL_WORDS] as const),
  ...(['JSON', 'YAML', 'TOML', 'Env', 'XML', 'HTML', 'CSS', 'Diff'] as const).map((name) => [name, words('')] as const),
]);

const KEYED: ReadonlySet<LanguageName> = new Set<LanguageName>(['JSON', 'YAML', 'TOML', 'Env', 'CSS', 'SCSS', 'Less', 'Sass']);
const TAGGED: ReadonlySet<LanguageName> = new Set<LanguageName>(['HTML', 'XML', 'Vue', 'Svelte', 'Liquid', 'Jinja']);
const DASHED: ReadonlySet<LanguageName> = new Set<LanguageName>(['CSS', 'SCSS', 'Less', 'Sass', 'HTML', 'XML', 'Vue', 'Svelte', 'YAML']);

const NO_QUOTES: Readonly<Partial<Record<LanguageName, string>>> = { Rust: '"', OCaml: '"', Haskell: '"' };

function rulesOf(language: LanguageName): Rules {
  const { line, block } = commentsOf(language);
  return {
    line,
    block,
    quotes: NO_QUOTES[language] ?? '"\'`',
    keywords: KEYWORDS.get(language) ?? C_LIKE,
    keys: KEYED.has(language),
    tags: TAGGED.has(language),
    dashes: DASHED.has(language),
  };
}

type Found = { readonly end: number; readonly capture: string | null };
type Reader = (text: string, at: number, rules: Rules) => Found | null;

const endOf = (text: string, mark: string, from: number): number => {
  const found = text.indexOf(mark, from);
  return found < 0 ? text.length : found;
};

const blockComment: Reader = (text, at, { block }) => {
  if (!block || !text.startsWith(block[0], at)) return null;
  return { end: Math.min(text.length, endOf(text, block[1], at + block[0].length) + block[1].length), capture: 'comment' };
};

const SPACE = /\s/;

const lineComment: Reader = (text, at, { line }) => {
  if (line === undefined || !text.startsWith(line, at)) return null;
  // `a#b` is no comment: a `#` starts one only at a line's start or after a space.
  if (line === '#' && at > 0 && !SPACE.test(text.charAt(at - 1))) return null;
  return { end: endOf(text, '\n', at), capture: 'comment' };
};

/** Where a string ends: its closing quote, or the line's end; three quotes and a backtick go over lines. */
function closingOf(text: string, at: number, mark: string): number {
  const many = mark.length > 1 || mark === '`';
  for (let next = at + mark.length; next < text.length; next += 1) {
    if (text[next] === '\\') next += 1;
    else if (text.startsWith(mark, next)) return next + mark.length;
    else if (!many && text[next] === '\n') return next;
  }
  return text.length;
}

const COLON_AFTER = /^[ \t]*[:=]/;

const stringReader: Reader = (text, at, { quotes, keys }) => {
  const quote = text.charAt(at);
  if (!quotes.includes(quote)) return null;
  const triple = quote.repeat(3);
  const end = closingOf(text, at, text.startsWith(triple, at) ? triple : quote);
  return { end, capture: keys && COLON_AFTER.test(text.slice(end, end + 8)) ? 'property' : 'string' };
};

const DIGIT = /\d/;
const NUMBER_PART = /[\w.]/;

const numberReader: Reader = (text, at) => {
  if (!DIGIT.test(text.charAt(at))) return null;
  let end = at + 1;
  while (NUMBER_PART.test(text.charAt(end))) end += 1;
  return { end, capture: 'number' };
};

const tagReader: Reader = (text, at, { tags }) => {
  if (!tags || text[at] !== '<') return null;
  const name = /^<\/?[A-Za-z][\w:.-]*/.exec(text.slice(at, at + 80));
  return name ? { end: at + name[0].length, capture: 'keyword' } : null;
};

const WORD_START = /[\p{L}_$@]/u;
const WORD_PART = /[\p{L}\p{N}_$]/u;

function wordEnd(text: string, at: number, dashes: boolean): number {
  let end = at + 1;
  while (WORD_PART.test(text.charAt(end)) || (dashes && text[end] === '-')) end += 1;
  return end;
}

const CAPITAL = /^\p{Lu}/u;
const SMALL = /\p{Ll}/u;

/** A name before a colon where keys are named, or an attribute before its value. */
function isKey(text: string, end: number, { keys, tags }: Rules): boolean {
  return (keys && COLON_AFTER.test(text.slice(end, end + 8))) || (tags && text[end] === '=');
}

function nameCapture(text: string, { at, end }: { at: number; end: number }, rules: Rules): string | null {
  const word = text.slice(at, end);
  if (CONSTANTS.has(word)) return 'constant';
  if (rules.keywords.has(rules.keywords === SQL_WORDS ? word.toLowerCase() : word)) return 'keyword';
  if (isKey(text, end, rules)) return 'property';
  if (text[end] === '(') return 'function';
  return rules.keywords === C_LIKE && CAPITAL.test(word) && SMALL.test(word) ? 'type' : null;
}

const wordReader: Reader = (text, at, rules) => {
  if (!WORD_START.test(text.charAt(at))) return null;
  const end = wordEnd(text, at, rules.dashes);
  return { end, capture: nameCapture(text, { at, end }, rules) };
};

const READERS: readonly Reader[] = [blockComment, lineComment, stringReader, numberReader, tagReader, wordReader];

function readAt(text: string, at: number, rules: Rules): Found {
  for (const reader of READERS) {
    const found = reader(text, at, rules);
    if (found) return found;
  }
  return { end: at + 1, capture: null };
}

const DIFF_LINE: Readonly<Record<string, string>> = { '+': 'string', '-': 'keyword', '@': 'function' };

/** A diff is coloured by how each line starts. */
function diffCaptures(text: string): Capture[] {
  const captures: Capture[] = [];
  let at = 0;
  for (const line of text.split('\n')) {
    const capture = DIFF_LINE[line.charAt(0)];
    if (capture !== undefined) captures.push([at, at + line.length, capture]);
    at += line.length + 1;
  }
  return captures;
}

/** [start, end, capture] for each coloured piece, as a grammar's highlights are. */
export function tokenize(text: string, language: LanguageName): Capture[] {
  if (language === 'Diff') return diffCaptures(text);
  const rules = rulesOf(language);
  const captures: Capture[] = [];
  let at = 0;
  while (at < text.length) {
    const { end, capture } = readAt(text, at, rules);
    if (capture !== null) captures.push([at, end, capture]);
    at = end;
  }
  return captures;
}
