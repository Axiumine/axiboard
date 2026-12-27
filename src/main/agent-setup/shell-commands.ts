// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Cuts a shell file into its commands, far enough to say what each one runs
// without saying what it is given: quotes, $( ), backticks, here-documents,
// arrays and comments. It does not run or expand anything.

import { endOfPieces, lineCounter } from './mask';

export interface ShellCommand {
  /** The words as written, quotes and all. */
  words: string[];
  line: number;
  /** The original, with the operator that follows and its here-documents: what the fingerprint is taken of. */
  raw: string;
  /** It runs another command inside itself. */
  runs: boolean;
  /** The rest of a file in which something is left open. */
  unfinished?: true;
}

interface Command extends ShellCommand {
  start: number;
}

interface Heredoc {
  end: string;
  tabs: boolean;
  quoted: boolean;
  owner: Command;
}

const BLANKS = [/[ \t]+/y];
/** The pieces the word that closes a here-document is written in. */
const DELIMITER = [/\\./y, /'[^'\n]*'/y, /"[^"\n]*"/y, /[^\s;&|<>()'"\\]+/y];
const SEPARATOR = /&&|\|\||;|&|\||\(|\)/y;

class Reader {
  readonly text: string;
  pos = 0;
  readonly commands: Command[] = [];
  private readonly lineAt: (offset: number) => number;
  private current: Command | null = null;
  private wordAt: number | null = null;
  private wordEnd = 0;
  private pending: Heredoc[] = [];
  /** Where the part that could not be read begins. */
  private openAt = 0;

  constructor(text: string) {
    this.text = text;
    this.lineAt = lineCounter(text);
  }

  read(): ShellCommand[] {
    while (this.pos < this.text.length) {
      this.openAt = this.current?.start ?? this.pos;
      if (!this.step()) return this.unfinished(this.openAt);
    }
    this.close('');
    const open = this.pending.find(Boolean);
    return open ? this.unfinished(open.owner.start) : this.commands;
  }

  private unfinished(start: number): ShellCommand[] {
    const whole = this.commands.filter((command) => command.start < start);
    return [...whole, { words: [], line: this.lineAt(start), raw: this.text.slice(start), runs: false, unfinished: true }];
  }

  private command(): Command {
    this.current ??= { words: [], line: this.lineAt(this.pos), raw: '', runs: false, start: this.pos };
    return this.current;
  }

  private openWord(): void {
    this.command();
    this.wordAt ??= this.pos;
  }

  private endWord(): void {
    if (this.wordAt === null) return;
    this.current?.words.push(this.text.slice(this.wordAt, this.pos).replaceAll('\\\n', ''));
    this.wordAt = null;
    this.wordEnd = this.pos;
  }

  private close(operator: string): void {
    this.endWord();
    const command = this.current;
    if (!command) return;
    command.raw = this.text.slice(command.start, this.wordEnd).replaceAll('\\\n', '') + operator;
    this.commands.push(command);
    this.current = null;
  }

  /** One step between the words of the file. */
  private step(): boolean {
    const char = this.text.charAt(this.pos);
    if (char === ' ' || char === '\t') this.endWord();
    else if (char === '\n') return this.newline();
    else if (char === '#' && this.wordAt === null) return this.comment();
    else if (this.text.startsWith('\\\n', this.pos)) this.pos += 1;
    else return this.other(char);
    this.pos += 1;
    return true;
  }

  private newline(): boolean {
    this.close('');
    this.pos += 1;
    return this.bodies();
  }

  private comment(): boolean {
    const end = this.text.indexOf('\n', this.pos);
    this.pos = end < 0 ? this.text.length : end;
    return true;
  }

  private other(char: string): boolean {
    if (char === '(') return this.parenthesis();
    const operator = this.separator();
    if (operator !== null) {
      // A new line and a semicolon say the same.
      this.close(operator === ';' ? '' : operator);
      this.pos += operator.length;
      return true;
    }
    this.openWord();
    return this.text.startsWith('<<', this.pos) ? this.heredoc() : this.element();
  }

  /** The operator here, unless it is part of a redirection (2>&1, &>, >|). */
  private separator(): string | null {
    SEPARATOR.lastIndex = this.pos;
    const found = SEPARATOR.exec(this.text)?.[0] ?? null;
    const redirects = /[<>]/.test(this.text.charAt(this.pos - 1)) && (found === '&' || found === '|');
    return redirects || this.text.startsWith('&>', this.pos) ? null : found;
  }

  /** An array, a process substitution or arithmetic is part of its word; any other parenthesis parts commands. */
  private parenthesis(): boolean {
    const before = this.text.charAt(this.pos - 1);
    const substitution = before === '<' || before === '>';
    if (this.text[this.pos + 1] === '(') {
      this.openWord();
      this.pos += 2;
      return this.arithmetic();
    }
    if (substitution || (this.wordAt !== null && before === '=')) {
      this.command().runs ||= substitution;
      this.pos += 1;
      return this.group();
    }
    this.close('(');
    this.pos += 1;
    return true;
  }

  private heredoc(): boolean {
    if (this.text.startsWith('<<<', this.pos)) {
      this.pos += 3;
      return true;
    }
    const tabs = this.text.charAt(this.pos + 2) === '-';
    const from = endOfPieces(this.text, this.pos + (tabs ? 3 : 2), BLANKS);
    this.pos = endOfPieces(this.text, from, DELIMITER);
    if (this.pos === from) return false;
    const word = this.text.slice(from, this.pos);
    this.pending.push({ end: word.replace(/['"\\]/g, ''), tabs, quoted: /['"\\]/.test(word), owner: this.command() });
    return true;
  }

  /** The texts of the here-documents announced on the line that just ended. */
  private bodies(): boolean {
    for (const doc of this.pending) {
      if (!this.body(doc)) {
        this.openAt = doc.owner.start;
        return false;
      }
    }
    this.pending = [];
    return true;
  }

  private body({ end, tabs, quoted, owner }: Heredoc): boolean {
    while (this.pos < this.text.length) {
      const newline = this.text.indexOf('\n', this.pos);
      const stop = newline < 0 ? this.text.length : newline;
      const line = this.text.slice(this.pos, stop);
      this.pos = stop + 1;
      owner.raw += `\n${line}`;
      if ((tabs ? line.replace(/^\t+/, '') : line) === end) return true;
      // An unquoted here-document expands what it holds.
      owner.runs ||= !quoted && /\$\((?!\()|`/.test(line);
    }
    return false;
  }

  /** One character, or all that a quote, a backslash or an expansion opens. */
  private element(): boolean {
    const char = this.text[this.pos];
    if (char === '\\') this.pos += 2;
    else if (char === "'") return this.until("'", false);
    else if (char === '"') return this.double();
    else if (char === '`') return this.backtick();
    else if (this.text.startsWith("$'", this.pos)) {
      this.pos += 1;
      return this.until("'", true);
    } else if (char === '$') return this.dollar();
    else this.pos += 1;
    return true;
  }

  /** From the quote at pos to the next one. */
  private until(quote: string, escapes: boolean): boolean {
    this.pos += 1;
    while (this.pos < this.text.length) {
      const char = this.text[this.pos];
      this.pos += escapes && char === '\\' ? 2 : 1;
      if (char === quote) return true;
    }
    return false;
  }

  private backtick(): boolean {
    this.command().runs = true;
    return this.until('`', true);
  }

  private double(): boolean {
    this.pos += 1;
    while (this.pos < this.text.length) {
      const char = this.text[this.pos];
      if (char === '"') {
        this.pos += 1;
        return true;
      }
      if (char === '`' && !this.backtick()) return false;
      if (char === '$' && !this.dollar()) return false;
      if (char !== '`' && char !== '$') this.pos += char === '\\' ? 2 : 1;
    }
    return false;
  }

  private dollar(): boolean {
    if (this.text.startsWith('$((', this.pos)) {
      this.pos += 3;
      return this.arithmetic();
    }
    if (this.text.startsWith('$(', this.pos)) {
      this.command().runs = true;
      this.pos += 2;
      return this.group();
    }
    if (this.text.startsWith('${', this.pos)) {
      this.pos += 2;
      return this.braces();
    }
    this.pos += 1;
    return true;
  }

  private braces(): boolean {
    while (this.pos < this.text.length) {
      if (this.text[this.pos] === '}') {
        this.pos += 1;
        return true;
      }
      if (!this.element()) return false;
    }
    return false;
  }

  /** After (( : to the parenthesis that closes both; << is a shift here, not a here-document. */
  private arithmetic(): boolean {
    let depth = 2;
    while (this.pos < this.text.length) {
      const char = this.text[this.pos];
      if (char === '(' || char === ')') {
        depth += char === '(' ? 1 : -1;
        this.pos += 1;
        // Closed apart, it was two subshells and not arithmetic.
        if (depth === 0) this.command().runs ||= this.text[this.pos - 2] !== ')';
        if (depth === 0) return true;
      } else if (!this.element()) return false;
    }
    return false;
  }

  /** After ( : the commands inside, to the ) that closes them. */
  private group(): boolean {
    while (this.pos < this.text.length) {
      const char = this.text.charAt(this.pos);
      if (char === ')') {
        this.pos += 1;
        return true;
      }
      if (!this.inGroup(char)) return false;
    }
    return false;
  }

  private inGroup(char: string): boolean {
    if (char === '#' && /[\s;(]/.test(this.text.charAt(this.pos - 1))) return this.comment();
    if (char === '\n') {
      this.pos += 1;
      return this.bodies();
    }
    if (char === '(') {
      this.pos += 1;
      return this.group();
    }
    return this.text.startsWith('<<', this.pos) ? this.heredoc() : this.element();
  }
}

/** Null when the reader cannot follow: nesting deep enough overflows it. */
function readAll(text: string): ShellCommand[] | null {
  try {
    return new Reader(text).read();
  } catch {
    return null;
  }
}

export function shellCommands(content: string): ShellCommand[] {
  const text = content.replaceAll('\r\n', '\n');
  return readAll(text) ?? [{ words: [], line: 1, raw: text, runs: false, unfinished: true }];
}
