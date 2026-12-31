// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user is told to look at in a skill's text, and in its files, before approving it. It finds the usual shapes only: a skill
// with no warning still has to be read.

/** The programs that run what they are given. */
const RUNNERS = new Set(['sh', 'bash', 'zsh', 'dash', 'python', 'python3', 'node', 'perl', 'ruby', 'iex']);
const FETCHES = /\b(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|base64 (?:-d|-D|--decode))\b/i;
/** What runs what another program writes: `$(curl`, `<(curl`, `iex (irm`. */
const SUBSTITUTED = /(?:[$<]\(\s*(?:curl|wget)\b|\biex\s*\(\s*(?:irm|iwr|New-Object)\b)/i;
const PERMISSIONS = ['--dangerously-', 'bypassPermissions', '--yolo', 'danger-full-access', '--ask-for-approval never', '--permission-mode auto', '--permission-mode dontAsk'];
const PROTECTIONS = ['--no-verify', 'Set-ExecutionPolicy Bypass', 'Set-ExecutionPolicy Unrestricted', 'chmod 777', 'chmod -R 777'];

/** The program a part of a pipe starts, without `sudo` and its folder. */
function programOf(part: string): string {
  const [first = '', second = ''] = part.trim().split(/\s+/);
  const program = first === 'sudo' ? second : first;
  return program.slice(program.lastIndexOf('/') + 1).replace(/[^\w-]/g, '');
}

/** A line that fetches or decodes something and pipes it into a program that runs it. */
function pipesIntoRunner(line: string): boolean {
  const [first = '', ...rest] = line.split('|');
  return FETCHES.test(first) && rest.some((part) => RUNNERS.has(programOf(part)));
}

const has = (text: string, words: readonly string[]): boolean => words.some((word) => text.includes(word));

const HIDDEN_COMMENT = 'It has a comment that a formatted view does not show.';

const CHECKS: readonly (readonly [(text: string) => boolean, string])[] = [
  // Format marks and private use; a joiner between two emoji is how they are written.
  [(text) => /[\p{Cf}\p{Co}]/u.test(text.replace(/\u200D(?=\p{Extended_Pictographic})/gu, '')), 'It has invisible characters.'],
  [(text) => /[A-Za-z0-9+/]{200}/.test(text), 'It has a long encoded block.'],
  [(text) => text.includes('<!--'), HIDDEN_COMMENT],
  [(text) => SUBSTITUTED.test(text) || text.split('\n').some(pipesIntoRunner), 'It downloads or decodes something and runs it (curl | sh).'],
  [(text) => has(text, PERMISSIONS), 'It turns the permissions of a CLI off.'],
  [(text) => has(text, PROTECTIONS), 'It turns a protection off.'],
];

/** The warnings of the texts of a skill, each once. */
export function checkSkill(...texts: readonly string[]): string[] {
  const all = texts.join('\n');
  return CHECKS.filter(([finds]) => finds(all)).map(([, warning]) => warning);
}

/** The same for the files a skill brings, each warning once with the files it is of. A comment is hidden only in Markdown. */
export function checkFiles(files: readonly { path: string; text: string }[]): string[] {
  return CHECKS.flatMap(([finds, warning]) => {
    const looked = warning === HIDDEN_COMMENT ? files.filter(({ path }) => path.toLowerCase().endsWith('.md')) : files;
    const found = new Set(looked.filter(({ text }) => finds(text)).map(({ path }) => path));
    return found.size ? [`${[...found].join(', ')}: ${warning}`] : [];
  });
}
