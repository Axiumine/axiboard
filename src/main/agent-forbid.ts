// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Command rules adapted from mrfoxes/crew (share/forbid and lib/gate.sh).
/*
MIT License

Copyright (c) 2026 Andrea Volpi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

export const DEFAULT_RULES = String.raw`# One regular expression per line. Prefix an exception with !.
# Above the first [..] line: both shells. In PowerShell, program names are read
# in lower case without .exe, and \ as /.
!cargo +fmt( +[^ ;&|]+)* +--check
!black +[^;&|]*--(check|diff)
!ruff +format +[^;&|]*--(check|diff)
!git +(checkout +-[bB]|switch +(-c|--create)) +[^ ;&|]+

# Commands that touch what is not yours in a shared working tree.
git +add +(.* )?(-[a-zA-Z]*[Au][a-zA-Z]*|--all|--update|\.)( |$)
git +commit +(.* )?-[a-zA-Z]*a[a-zA-Z]*( |$)
git +commit +(.* )?--(all|amend)( |$)
git +(stash|restore|clean|rebase|pull|merge|checkout|switch|cherry-pick|am)( |$)
git +reset
git +branch +(.* )?(-[a-zA-Z]*[Df][a-zA-Z]*|--force)( |$)
git +worktree +remove( |$)

# A formatter over the tree (., a directory, a glob, ./...) rewrites files
# that are not yours; over your own files it is fine.
cargo +fmt
(^|[ ;&|(])go +fmt( |$)
gofmt +(.* )?-[a-zA-Z]*w[a-zA-Z]*( +[^ ;&|]+)* +(\.|[^ ;&|]*\*[^ ;&|]*|[^ ;&|]*(/|\.\.\.))( |$)
prettier +(.* )?(-w|--write)( +[^ ;&|]+)* +(\.|[^ ;&|]*\*[^ ;&|]*|[^ ;&|]*(/|\.\.\.))( |$)
(^|[ ;&|(])black( +[^ ;&|]+)* +(\.|[^ ;&|]*\*[^ ;&|]*|[^ ;&|]*(/|\.\.\.))( |$)
ruff +format( +[^ ;&|]+)* +(\.|[^ ;&|]*\*[^ ;&|]*|[^ ;&|]*(/|\.\.\.))( |$)
ruff +format *([;&|]|$)

# History that cannot be taken back.
git +push +(.* )?(-[a-zA-Z]*f[a-zA-Z]*|--force[^ ]*|--mirror)( |$)
git +push +(.* )?\+[^ ]+
git +push +(.* )?(-d|--delete) +(main|master)( |$)
git +push +(.* )?:(main|master)( |$)
git +(filter-branch|filter-repo)( |$)

# Another agent's processes, the machine, and deletions.
(^|[ ;&|(])(kill|pkill|killall)
(^|[ ;&|(])sudo
find +(.* )?-delete( |$)

# [Bash]
# Not for PowerShell: there rm is Remove-Item, and -Force has an r in it.
rm +(.* )?(-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)( |$)

# [PowerShell]
# For the PowerShell tool only, in any case of letters. Deletions of a tree:
# Remove-Item and its aliases with -Recurse (or a short form of it, such as -r).
(^|[;&|({=]) *([\w.]+[\\/])?(remove-item|rm|ri|del|erase|rd|rmdir)(\.exe)?( +("[^"]*"|'[^']*'|[^;&|"' ])+)*? +-(r(e(c(u(r(se?)?)?)?)?)?|[dfiv]*r[dfirv]*|-recursive)(?![\w-])(?! *: *\$false)
(^|[;&|({=]) *(get-childitem|gci|ls|dir)( +("[^"]*"|'[^']*'|[^;&|"' ])+)*? +-r(e(c(u(r(se?)?)?)?)?)?(?![\w-])[^;]*[|{] *(remove-item|rm|ri|del|erase|rd|rmdir)(?![\w-])
Directory\]::Delete\([^;]*, *\$true
(^|[;&|({=]) *cmd(\.exe)?( +/[a-z](:\w+)?)* +/[ck] +["']?(.*[&|( ])?(rd|rmdir|del|erase)( *| +.* )/s( |/|"|'|$)
# Processes, and more rights.
(^|[;&|({=]) *(stop-process|spps|taskkill)(\.exe)?(?![\w-])
\.Kill\(
-Verb[ :]+["']?RunAs(?!\w)
(^|[;&|({=]) *runas(\.exe)?(?![\w-])
`;

/** The patterns that forbid, and the exceptions (`!` lines). */
export interface RuleList {
  rules: RegExp[];
  exceptions: RegExp[];
}

/**
 * The compiled rules of a rules file: what holds a Bash command, and what holds
 * a PowerShell one, which is what both shells share and its own.
 */
export interface ParsedRules extends RuleList {
  powershell: { shared: RuleList; own: RuleList };
}

/** An expression, or null for one that does not compile. */
function compiled(source: string, flags?: string): RegExp | null {
  try {
    // eslint-disable-next-line security/detect-non-literal-regexp -- the rules are the lines of the user's own rules file
    return new RegExp(source, flags);
  } catch {
    return null;
  }
}

const emptyList = (): RuleList => ({ rules: [], exceptions: [] });

// A line that does not compile is left out: one mistake must not hold every
// command. The settings refuse such a line (settings-model.js); one saved
// before they did may still be in the file.
function add(list: RuleList, line: string, anyCase: string): void {
  const isException = line.startsWith('!');
  const rule = isException ? compiled(line.slice(1), `g${anyCase}`) : compiled(line, anyCase);
  if (rule) (isException ? list.exceptions : list.rules).push(rule);
}

type Section = 'shared' | 'bash' | 'powershell';

const SECTIONS = new Map<string, Section>([
  ['# [Bash]', 'bash'],
  ['# [PowerShell]', 'powershell'],
]);

/**
 * A list with a "# [Bash]" or a "# [PowerShell]" line, as the built-in one, says
 * which lines are for which shell. Any other list holds both, and PowerShell reads all of it in
 * any case of letters, as it reads its commands.
 */
export function parseRules(text: string): ParsedRules {
  const lines = text.split(/\r?\n/);
  const sectioned = lines.some((line) => SECTIONS.has(line.trim()));
  const bash = emptyList();
  const powershell = { shared: emptyList(), own: emptyList() };
  let section: Section = 'shared';
  for (const line of lines) {
    const header = SECTIONS.get(line.trim());
    section = header ?? section;
    // A header is never a rule, even with spaces around it.
    if (header || !line.trim() || line.startsWith('#')) continue;
    if (section !== 'powershell') add(bash, line, '');
    if (!sectioned || section === 'powershell') add(powershell.own, line, 'i');
    else if (section === 'shared') add(powershell.shared, line, '');
  }
  return { ...bash, powershell };
}

// What may stand between a wrapper and the git it runs: `-n 10` of nice, NAME=value of env. Each starts with a space and
// the two cannot begin alike, so there is one way to read them.
const wrapperWords = '(?: +(?:-n +\\d+|[A-Za-z_]\\w*=[^ ]*))*';
const gitWrapper = new RegExp('(^|[ ;&|(])(?:env|command|nice|time)' + wrapperWords + ' +git( |$)', 'g');
// An option of git's own that takes a value, and that value: quoted either way, or a word.
const valuedOption = '(?:-[Cc] +|--(?:git-dir|work-tree|namespace|exec-path|super-prefix|config-env)(?: +|=))';
const givenValue = '(?:\'[^\']*\'|"[^"]*"|[^ ]+)';
const gitOptionValue = new RegExp('git +' + valuedOption + givenValue, 'g');
const gitFlag = /git +(?:--no-pager|--paginate|-p|-P|--bare|--no-replace-objects|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks|--no-advice)( |$)/g;

function firstMatch(command: string, { rules, exceptions }: RuleList): string | null {
  let previous: string;
  do {
    previous = command;
    command = command.replace(gitWrapper, '$1git ').replace(gitOptionValue, 'git').replace(gitFlag, 'git ');
  } while (previous !== command);
  for (const exception of exceptions) command = command.replace(exception, '');
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- an agent's command, read under a time limit that holds it when the limit runs out (agent-guard.ts)
  const match = rules.find((rule) => rule.test(command));
  return match ? match.source : null;
}

// PowerShell's own writing, brought to what the shared rules know: GIT.EXE and
// C:\tools\git.exe run git, and .\ is ./ (the flags of a program keep their case).
// A command's first word starts a line, follows a separator or is what a
// variable is set to.
const firstWord = /((?:\$[\w:.]+ *=|^|[;&|({]) *)([^ ;&|({=$]+)/g;
const programName = /^([a-z][\w-]*)(?:\.exe)?$/i;
const asProgram = (word: string): string => {
  const name = programName.exec(word.slice(Math.max(word.lastIndexOf('\\'), word.lastIndexOf('/')) + 1))?.[1];
  return name ? name.toLowerCase() : word;
};
const asShared = (command: string): string => command.replace(firstWord, (_match, before: string, word: string) => before + asProgram(word)).replaceAll('\\', '/');

// A PowerShell command as one line. A backtick at the end of a line continues
// it, and so does a pipe, an opening bracket or a comma, or a pipe that starts
// the next line; any other new line ends the command.
function asOneLine(command: string): string {
  const lines = command
    .replaceAll('\t', ' ')
    .replace(/`\r?\n/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.reduce((joined, line) => {
    if (!joined) return line;
    const goesOn = line.startsWith('|') || ['|', '{', '(', ','].some((end) => joined.endsWith(end));
    return `${joined}${goesOn ? ' ' : ' ; '}${line}`;
  }, '');
}

/** The first rule that holds `command`, run by the tool `tool` (Bash or PowerShell), or null. */
export function forbiddenBy(command: string, parsed: ParsedRules, tool = 'Bash'): string | null {
  if (tool !== 'PowerShell') return firstMatch(command, parsed);
  const line = asOneLine(command);
  return firstMatch(asShared(line), parsed.powershell.shared) ?? firstMatch(line, parsed.powershell.own);
}
