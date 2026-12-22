// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which words of a command are code that runs, and not values: what a shell, an
// interpreter or a remote shell is given.

/** An option after which comes its secret, as far as the name of the option says. */
export const SECRET_OPTION = /^(?:-[Hpu]|--?[\w-]*(?:token|secret|pass|pwd|key|auth|cred|header|cookie|user)[\w-]*)$/i;
const SHORT_OPTION = /^-[Hpu]$/;

/** A shell, and the option after which it reads its argument as a script. */
const SHELL = /(?:^|[\\/])(?:(?:ba|z|da|k)?sh|cmd|pwsh|powershell)(?:\.exe)?$/i;
const SCRIPT_OPTION = /^(?:-[a-z]{0,3}c|\/c|-command)$/i;
/** A program that runs what it is given, and the option that comes before the code. */
const INTERPRETERS: ReadonlyArray<[RegExp, RegExp]> = [
  [SHELL, SCRIPT_OPTION],
  [/(?:^|[\\/])(?:node|bun|deno)(?:\.exe)?$/i, /^(?:-e|-p|-pe|--eval|--print|eval)$/],
  [/(?:^|[\\/])python[\d.]*(?:\.exe)?$/i, /^-[A-Za-z]{0,3}c$/],
  [/(?:^|[\\/])(?:ruby|perl)(?:\.exe)?$/i, /^-[a-z]{0,3}[eE]$/],
  [/(?:^|[\\/])php(?:\.exe)?$/i, /^-r$/],
  [/(?:^|[\\/])osascript$/i, /^-e$/],
  [/(?:^|[\\/])(?:su|npx|npm)(?:\.cmd|\.exe)?$/i, /^(?:-c|--command|--call)$/],
];
/** Every argument of these may be code: what a remote shell runs, a program of awk. */
const ALL_CODE = /(?:^|[\\/])(?:ssh|[gmn]?awk)(?:\.exe)?$/i;
/** Their own -u, -p and -H take no secret: what follows may be what they run. */
const RUNNER = /(?:^|[\\/])(?:node|bun|deno|python[\d.]*|ruby|perl|php|sudo|xargs)(?:\.exe)?$/i;
/** A file that is run: the options after it are its own. */
const SCRIPT_FILE = /^[^-\s][^\s;=(]*\.\w+$/;

const matches = (pattern: RegExp, word: unknown): boolean => typeof word === 'string' && pattern.test(word);

/** Whether the word after `words` is code by the option before it: an interpreter, then that option. */
function followsCodeOption(words: readonly unknown[]): boolean {
  const option = words.at(-1);
  for (const word of words.slice(0, -1).reverse()) {
    const found = INTERPRETERS.find(([program]) => matches(program, word));
    if (found) return matches(found[1], option);
    if (matches(SCRIPT_FILE, word)) return false;
  }
  return false;
}

/** eval, ssh and awk take code wherever it stands. */
const takesCodeAnywhere = (words: readonly unknown[]): boolean =>
  words.find(word => word !== undefined) === 'eval' || words.some(word => matches(ALL_CODE, word));

/** Whether `-u`, `-p` or `-H` at the end of `words` is an option of a shell, an interpreter, sudo or xargs. */
function isRunnersOption(words: readonly unknown[]): boolean {
  if (!matches(SHORT_OPTION, words.at(-1))) return false;
  const before = words.slice(0, -1).reverse();
  const program = before.find(word => !matches(/^-/, word));
  return matches(SHELL, program) || matches(RUNNER, program);
}

/** What the word after `words` is: code, the secret of an option, or neither. */
export function kindOfNext(words: readonly unknown[]): 'code' | 'secret' | 'other' {
  if (followsCodeOption(words)) return 'code';
  if (matches(SECRET_OPTION, words.at(-1)) && !isRunnersOption(words)) return 'secret';
  return takesCodeAnywhere(words) ? 'code' : 'other';
}
