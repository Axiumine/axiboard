// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The symbols of a file, as the desktop's Go to Symbol lists them: classes, functions, methods and types of code, the
// headings of Markdown, the top keys of JSON and YAML, the rules of CSS, the functions of a shell script, the tables of
// TOML and the stages of a Dockerfile. Read from the lines, with no syntax tree; and the text folded to its top lines.
import { leadingBlanks, leadingColumns } from '@axiboard/shared/editor-text';
import type { LanguageName } from '@axiboard/shared/code-languages';

interface FileSymbol {
  readonly name: string;
  readonly kind: string;
  /** From 0. */
  readonly line: number;
  /** The name of the symbol it is in, or ''. */
  readonly container: string;
}

interface Found {
  readonly name: string;
  readonly kind: string;
  /** How deep it is; else by the line's indentation. */
  readonly depth?: number;
}

type Reader = (line: string) => Found | null;

const named = (match: RegExpExecArray | null, kind: string): Found | null => {
  const [, name = ''] = match ?? [];
  return name ? { name: name.trim(), kind } : null;
};

const heading: Reader = (line) => {
  const match = /^(#{1,6}) (.*)$/.exec(line);
  const [, marks = '', title = ''] = match ?? [];
  return title.trim() ? { name: title.trim(), kind: 'heading', depth: marks.length - 1 } : null;
};

const selector: Reader = (line) => {
  const text = line.trim();
  return text.endsWith('{') ? { name: text.slice(0, -1).trim() || '{', kind: 'selector' } : null;
};

const jsonKey: Reader = (line) => (leadingColumns(leadingBlanks(line), 2) <= 2 ? named(/^[ \t]*"([^"]+)"[ \t]*:/.exec(line), 'key') : null);
const yamlKey: Reader = (line) => named(/^([^\s#:-][^:]*):(?:\s|$)/.exec(line), 'key');
const table: Reader = (line) => named(/^[ \t]*\[\[?([^\]]+)\]/.exec(line), 'module');
const stage: Reader = (line) => {
  const [first = '', ...rest] = line.trim().split(/\s+/);
  if (first.toUpperCase() !== 'FROM' || !rest.length) return null;
  const as = rest.findIndex((word) => word.toUpperCase() === 'AS');
  return { name: as < 0 ? line.trim() : rest.slice(as + 1).join(' ') || line.trim(), kind: 'module' };
};
const shellFunction: Reader = (line) => named(/^[ \t]*([A-Za-z_][\w:.-]*)[ \t]*\(\)/.exec(line), 'function') ?? named(/^[ \t]*function[ \t]+([A-Za-z_][\w:.-]*)/.exec(line), 'function');

const KINDS: Readonly<Record<string, string>> = {
  class: 'class',
  struct: 'struct',
  interface: 'interface',
  trait: 'interface',
  protocol: 'interface',
  type: 'type',
  enum: 'enum',
  function: 'function',
  func: 'function',
  fn: 'function',
  fun: 'function',
  def: 'function',
  impl: 'class',
  mod: 'module',
  module: 'module',
  namespace: 'module',
  object: 'class',
};

const MODIFIERS: ReadonlySet<string> = new Set(['export', 'default', 'declare', 'async', 'pub', 'public', 'private', 'protected', 'internal', 'static', 'final', 'abstract', 'sealed', 'open', 'override', 'unsafe', 'virtual', 'data', 'local', 'crate', '(', ')']);
const NOT_METHODS: ReadonlySet<string> = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'new', 'throw', 'await', 'function']);
const VARIABLES: ReadonlySet<string> = new Set(['const', 'let', 'var']);
const WORDS = /[\p{L}_$][\p{L}\p{N}_$]*|\S/gu;
const NAME = /^[\p{L}_$]/u;

/** A name after a keyword: `function* f`, `func (r T) Name`. */
function nameAfter(words: readonly string[]): string {
  const rest = words[0] === '(' ? words.slice(words.indexOf(')') + 1) : words;
  return rest.find((word) => NAME.test(word)) ?? '';
}

/** `const f = () => {}` and `x = function () {}`. */
function variable(words: readonly string[]): Found | null {
  const [name = '', equals = ''] = words;
  const value = words.slice(2);
  const isFunction = value[0] === '(' || value.includes('function') || value.includes('=') || value[0] === 'async';
  return equals === '=' && isFunction ? { name, kind: 'function' } : null;
}

function declared(words: readonly string[]): Found | null {
  const at = words.findIndex((word) => !MODIFIERS.has(word));
  const keyword = words[at] ?? '';
  const after = words.slice(at + 1);
  if (VARIABLES.has(keyword)) return variable(after);
  const kind = KINDS[keyword];
  const name = kind === undefined ? '' : nameAfter(after);
  return kind !== undefined && name ? { name, kind } : null;
}

/** `name(…) {`, with a word before it that is its type or nothing: a method of a class, or a function of C. */
function method(words: readonly string[]): Found | null {
  const at = words.indexOf('(') - 1;
  const name = words[at] ?? '';
  const isPlain = words.slice(0, Math.max(0, at)).every((word) => NAME.test(word) || ['*', '<', '>', ':', '&', '[', ']'].includes(word));
  const opens = words.at(-1) === '{';
  return opens && isPlain && NAME.test(name) && !NOT_METHODS.has(name) && !NOT_METHODS.has(String(words[0])) ? { name, kind: 'method' } : null;
}

const code: Reader = (line) => {
  const text = line.trim();
  if (text.startsWith('//') || text.startsWith('*') || text.startsWith('#')) return null;
  const words = text.match(WORDS) ?? [];
  return declared(words) ?? method(words);
};

const READERS: Readonly<Partial<Record<LanguageName, Reader>>> = { Markdown: heading, CSS: selector, SCSS: selector, Less: selector, JSON: jsonKey, YAML: yamlKey, TOML: table, Dockerfile: stage, Shell: shellFunction };

/** The symbols of the text, in order. */
export function symbolsOf(text: string, language: LanguageName): FileSymbol[] {
  const read = READERS[language] ?? code;
  const symbols: FileSymbol[] = [];
  const around: { depth: number; name: string }[] = [];
  text.split('\n').forEach((line, at) => {
    const found = read(line);
    if (!found) return;
    const depth = found.depth ?? leadingColumns(leadingBlanks(line), 4);
    while (around.some((one) => one.depth >= depth)) around.pop();
    symbols.push({ name: found.name, kind: found.kind, line: at, container: around.at(-1)?.name ?? '' });
    around.push({ depth, name: found.name });
  });
  return symbols;
}

interface Fold {
  /** From 0. */
  readonly line: number;
  readonly text: string;
  /** The lines of its block, which the folded view does not show. */
  readonly hidden: number;
}

/** The lines at the least indentation, each with how many lines its block hides: every block folded. */
export function folded(text: string): Fold[] {
  const lines = text.split('\n');
  const depths = lines.map((line) => (line.trim() ? leadingColumns(leadingBlanks(line), 4) : Number.POSITIVE_INFINITY));
  // A file may have more lines than a call takes arguments.
  const top = depths.reduce((least, depth) => Math.min(least, depth), Number.POSITIVE_INFINITY);
  const heads = depths.flatMap((depth, at) => (depth === top ? [at] : []));
  return heads.map((at, index) => {
    const block = lines.slice(at + 1, heads[index + 1] ?? lines.length);
    const full = block.findLastIndex((line) => line.trim());
    return { line: at, text: String(lines[at]), hidden: full + 1 };
  });
}
