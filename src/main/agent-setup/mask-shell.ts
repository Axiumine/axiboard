// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a command of local.sh may show: its keywords, the names it assigns and
// the program it runs. Never an argument or a value.
import type { SetupEntry } from './compare';
import { cut, maskName, maskText, pemLines, HIDDEN } from './mask';
import type { Hash } from './mask';
import { shellCommands } from './shell-commands';
import type { ShellCommand } from './shell-commands';

const DECLARES = new Set(['export', 'declare', 'readonly', 'local', 'typeset']);
const KEPT = new Set([...DECLARES, 'if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '}', 'env', 'command', 'exec', 'nohup', 'time', 'sudo']);
const NAME = /^[A-Za-z_]\w*/;
const SUBSCRIPT = /^\[[^\]]*]/;
const ASSIGNS = /^\+?=/;
const PROGRAM = /^[\w.~/+:-]{1,40}$/;
/** A file that is read, written as a plain word. */
const PLAIN_PATH = /^[^\s`()<>]{1,120}$/;
const SECRET_NAME = /token|secret|pass|key|pwd|auth|cred/i;

interface Prefix {
  shown: string[];
  rest: string[];
  declares: boolean;
  assigns: boolean;
  /** A secret's name was given nothing: the word that follows may be what was meant for it. */
  stray: boolean;
}

/** NAME=, NAME+= or NAME[key]= at the head of a word; `empty` when nothing is given to it. */
function assignmentOf(word: string): { name: string; empty: boolean } | null {
  const name = NAME.exec(word)?.[0];
  if (name === undefined) return null;
  const rest = word.slice(name.length).replace(SUBSCRIPT, '');
  return ASSIGNS.test(rest) ? { name, empty: rest.endsWith('=') } : null;
}

function prefixOf(words: string[]): Prefix {
  const prefix: Prefix = { shown: [], rest: [], declares: false, assigns: false, stray: false };
  for (const word of words) {
    const assignment = assignmentOf(word);
    if (assignment) {
      prefix.shown.push(`${maskName(assignment.name)}=${HIDDEN}`);
      prefix.assigns = true;
      prefix.stray ||= assignment.empty && SECRET_NAME.test(assignment.name);
    } else if (KEPT.has(word) || (prefix.declares && /^-[A-Za-z]+$/.test(word))) {
      prefix.shown.push(word);
      prefix.declares ||= DECLARES.has(word);
    } else break;
  }
  // Each word taken is shown as one.
  prefix.rest = words.slice(prefix.shown.length);
  return prefix;
}

/**
 * What export and its like are given is never a program. A bare name is shown when nothing is assigned
 * before it: after that it may be the rest of a value nobody quoted.
 */
function declaredName({ rest, assigns }: Prefix): string[] {
  const [word = ''] = rest;
  if (assigns || NAME.exec(word)?.[0] !== word) return ['…'];
  return rest.length > 1 ? [maskName(word), '…'] : [maskName(word)];
}

/** A word that reads as the name of a program, with nothing in it to hide. */
const isProgramName = (word: string): boolean => word === '[' || word === '[[' || (PROGRAM.test(word) && maskText(word) === word);

/** The program and, for a file that is read in, which one; the rest is three dots. */
function programOf({ rest, stray }: Prefix): string[] {
  const [word = '', next = ''] = rest;
  const shown = [!stray && isProgramName(word) ? word : 'command'];
  if ((word === 'source' || word === '.') && PLAIN_PATH.test(next)) shown.push(maskText(next));
  return rest.length > shown.length ? [...shown, '…'] : shown;
}

function textOf({ words, runs, unfinished }: ShellCommand): string {
  if (unfinished) return 'unfinished statement';
  const prefix = prefixOf(words);
  const tail = prefix.declares ? declaredName(prefix) : programOf(prefix);
  const parts = [...prefix.shown, ...(prefix.rest.length ? tail : [])];
  return cut(`${parts.join(' ')}${runs ? ' (runs a command)' : ''}`);
}

/** One entry for each command of a shell file; comments and blank lines say nothing. */
export function shellEntries(content: string, hash: Hash): SetupEntry[] {
  const pem = pemLines(content.split('\n'));
  return shellCommands(content).map((command) => ({
    h: hash(command.raw),
    n: command.line,
    t: pem[command.line - 1] ? HIDDEN : textOf(command),
  }));
}
