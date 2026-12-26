// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where one command ends and the next begins in a text that may be shell, those
// of the code it quotes too. It only finds the places: it hides nothing.
import { kindOfNext } from './code';

/** What a shell reads as one piece, so that a quote that closes is never taken for one that opens. */
const QUOTES = [/\\[\s\S]/y, /'[^']*'/y, /"(?:\\.|[^"\\])*"/y];
/** How a shell writes an apostrophe in a text between single quotes. */
const APOSTROPHE = "'\\''";
/** Code between single quotes to its end: an apostrophe of its own does not close it. */
const SINGLE_QUOTED_CODE = /'(?:[^']|'\\'')*'/y;
/** In code that was quoted, a quote written \" or as an apostrophe opens and closes a text too. */
const NESTED_QUOTES = [/\\"(?:(?!\\")[^"\n])*\\"/y, /'\\''(?:(?!'\\'')[\s\S])*'\\''/y, ...QUOTES];
/** An apostrophe in a comment opens nothing. */
const COMMENT = /(?<![^\s;&|(])#[^\n]*/y;
/** The word that closes a here-document, after its <<. */
const HEREDOC = /(?<!<)<<(?!<)-?[ \t]*\\?(["']?)(\w+)\1/y;
/** Backticks around one plain word may be a text of a script; around more they run a command. */
const PLAIN_BACKTICKS = /`[^`\s;&|/]*`/y;
/** The last one: NAME= given nothing, so what follows the blanks is a program. */
const OPERATORS = [/\$\(|[;&|)`\n]+|\(/y, /(?<=(?<![^\s;&|(])[A-Za-z_]\w*=)[ \t]+(?![ \t"'])/y];
const QUOTED_OPERATOR = /[;&|]+|\n/g;
/** Double quotes that run a command inside themselves. */
const SUBSTITUTED_OPERATOR = /[;&|]+|\$\(|[`)\n]/g;
/** A quote right after NAME= or name: holds a value, unless the name is the option that takes code. */
const GIVEN = /[=:]$/;
const EVAL_ATTACHED = /(?<!\S)--(?:eval|print)=$/;
/** As far back as the words that make a quote code are looked for: a long command is read once per quote. */
const LOOK_BACK = 500;

type Operator = [number, string];

const matchAt = (pattern: RegExp, text: string, at: number): RegExpExecArray | null => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};

const firstAt = (patterns: readonly RegExp[], text: string, at: number): string | undefined =>
  patterns.map(pattern => matchAt(pattern, text, at)?.[0]).find(found => found !== undefined);

/** Whether a place of a double-quoted text is in a command that it runs: after a $( or a backtick that is still open. */
function isSubstituted(literal: string, at: number): boolean {
  const before = literal.slice(0, at);
  const count = (mark: string): number => before.split(mark).length - 1;
  return literal.startsWith('"') && (count('$(') > count(')') || count('`') % 2 === 1);
}

/** Inside quotes `;`, `&` and `|` are taken for operators only in a command, beside a quote or between blanks: a password holds them too. */
function partsCommands(literal: string, at: number, operator: string): boolean {
  if (!/^[;&|]/.test(operator) || isSubstituted(literal, at)) return true;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
  const before = literal.charAt(at - 1);
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
  const after = literal.charAt(at + operator.length);
  return /["']/.test(before) || /["']/.test(after) || (/\s/.test(before) && /\s/.test(after));
}

/** The operators of a quoted text or a comment. */
function quotedOperators(piece: string, from: number): Operator[] {
  if (piece.startsWith('\\')) return [];
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the regexp has no repetition it can backtrack over; the rule fires on any test of a parameter
  const pattern = piece.startsWith('"') && /\$\(|`/.test(piece) ? SUBSTITUTED_OPERATOR : QUOTED_OPERATOR;
  return [...piece.matchAll(pattern)]
    .filter(({ index, 0: operator }) => partsCommands(piece, index, operator))
    .map(({ index, 0: operator }) => [from + index, operator]);
}

/** Whether the quote that follows `command` holds code: what sh -c, eval, ssh or an interpreter runs. */
function holdsCode(command: string): boolean {
  if (GIVEN.test(command)) return EVAL_ATTACHED.test(command);
  return kindOfNext(command.trim().split(/\s+/)) === 'code';
}

class Finder {
  readonly found: Operator[] = [];
  private at = 0;
  /** Where the command being read begins. */
  private start = 0;
  /** The words that close the here-documents announced on this line. */
  private readonly pending: string[] = [];

  private readonly text: string;
  private readonly quotes: readonly RegExp[];

  constructor(text: string, quotes: readonly RegExp[]) {
    this.text = text;
    this.quotes = quotes;
  }

  find(): Operator[] {
    while (this.at < this.text.length) this.step();
    return this.found;
  }

  private step(): void {
    const quoted = firstAt(this.quotes, this.text, this.at);
    if (quoted !== undefined) {
      this.quoted(quoted);
      return;
    }
    const plain = this.aside() ?? this.heredoc() ?? matchAt(PLAIN_BACKTICKS, this.text, this.at)?.[0];
    if (plain === undefined) this.plain();
    else this.at += plain.length;
  }

  /** A comment, whose operators still part commands: the text may not be shell. */
  private aside(): string | undefined {
    const comment = matchAt(COMMENT, this.text, this.at)?.[0];
    if (comment !== undefined) this.found.push(...quotedOperators(comment, this.at));
    return comment;
  }

  private heredoc(): string | undefined {
    const found = matchAt(HEREDOC, this.text, this.at);
    if (!found) return undefined;
    this.pending.push(...found.slice(2));
    return found[0];
  }

  private plain(): void {
    const operator = firstAt(OPERATORS, this.text, this.at);
    if (operator === undefined) {
      this.at += 1;
      return;
    }
    this.found.push([this.at, operator]);
    this.at += operator.length;
    this.start = this.at;
    if (operator.includes('\n') && this.pending.length) this.bodies();
  }

  /** A quoted text is one piece, unless it is code: then its quotes part it from what is around it. */
  private quoted(literal: string): void {
    const from = this.at;
    // A character after a backslash, with no quote around anything.
    const escaped = literal.startsWith('\\');
    if ((escaped && literal.length === 2) || !holdsCode(this.text.slice(Math.max(this.start, from - LOOK_BACK), from))) {
      this.at += literal.length;
      this.found.push(...quotedOperators(literal, from));
      return;
    }
    const apostrophes = literal.startsWith(APOSTROPHE);
    const piece = apostrophes ? literal : (matchAt(SINGLE_QUOTED_CODE, this.text, from)?.[0] ?? literal);
    this.at += piece.length;
    const width = apostrophes ? APOSTROPHE.length : Number(escaped) + 1;
    const inner = new Finder(piece.slice(width, -width), NESTED_QUOTES).find();
    const moved = inner.map(([at, operator]): Operator => [from + width + at, operator]);
    this.found.push([from, piece.slice(0, width)], ...moved, [this.at - width, piece.slice(-width)]);
  }

  /** The lines of a here-document: a quote left open on one of them ends there. */
  private bodies(): void {
    while (this.pending.length && this.at < this.text.length) {
      const end = this.text.indexOf('\n', this.at);
      const stop = end < 0 ? this.text.length : end;
      const line = this.text.slice(this.at, stop);
      if (line.trim() === this.pending[0]) this.pending.shift();
      const inner = new Finder(line, this.quotes).find();
      this.found.push(...inner.map(([at, operator]): Operator => [this.at + at, operator]));
      if (end >= 0) this.found.push([end, '\n']);
      this.at = stop + 1;
      this.start = this.at;
    }
  }
}

/** Where each operator of a command is, in the order of the text. */
export const operatorsOf = (text: string): Array<[number, string]> => new Finder(text, QUOTES).find();
