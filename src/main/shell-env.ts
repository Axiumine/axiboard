// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-env.js — a terminal sources its project's local.sh files (and its
// folder's) at the end of its shell's own startup, so they win over the
// user's startup files the same way they do in an agent session, where they
// go in front of the command (shell-profiles.js envSourcePrefix). A terminal
// is an interactive login shell with no command to put them in front of, so
// the shell reaches them through small startup files the app keeps in its
// data folder:
//
//   zsh   ZDOTDIR points at them; each sources the user's own file of the same
//         name (from the user's ZDOTDIR, or HOME), and the last one sources
//         the environment files and gives ZDOTDIR back.
//   bash  --rcfile, without -l (bash ignores --rcfile in a login shell): it
//         reads what a login reads (/etc/profile, then the first of
//         ~/.bash_profile, ~/.bash_login and ~/.profile), then the files.
//   sh    ENV, which an interactive sh reads after its profile: the user's own
//         ENV first, then the files.
//
// The list travels in AXIBOARD_ENV_FILES, one path per line, and every
// AXIBOARD_ variable is gone once the shell is up. Other shells, and WSL,
// start as before.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { isPosixShell, isWindows } from './shell-profiles';
import { isList } from '../common/unknown-values';

const HEADER = '# Written by Axiboard, which rewrites it: a terminal reads your own\n' + '# startup files through this one, then the local.sh files of its project.\n';

// zsh: the user's file of the same name, read with the user's ZDOTDIR, which
// the file may change (it is taken back for the next one).
// Quoted throughout: the user's .zshenv may turn on SH_WORD_SPLIT.
const zshUserFile = (name: string): string => `ZDOTDIR="\${AXIBOARD_USER_ZDOTDIR:-$HOME}"
[[ -f "$ZDOTDIR/${name}" ]] && builtin source "$ZDOTDIR/${name}"
AXIBOARD_USER_ZDOTDIR="$ZDOTDIR"
ZDOTDIR="$AXIBOARD_ZDOTDIR"
`;

const ZSH_FINISH = `${HEADER}ZDOTDIR="\${AXIBOARD_USER_ZDOTDIR:-$HOME}"
if [[ -z "$AXIBOARD_ZDOTDIR_WAS_SET" && "$ZDOTDIR" == "$HOME" ]]; then unset ZDOTDIR; else export ZDOTDIR; fi
for AXIBOARD_ENV_FILE in "\${(@f)AXIBOARD_ENV_FILES}"; do
  if [[ -f "$AXIBOARD_ENV_FILE" ]]; then set -a; builtin source "$AXIBOARD_ENV_FILE"; set +a; fi
done
unset AXIBOARD_ENV_FILE AXIBOARD_ENV_FILES AXIBOARD_USER_ZDOTDIR AXIBOARD_ZDOTDIR AXIBOARD_ZDOTDIR_WAS_SET
`;

export const WRAPPERS: Record<string, string> = {
  'zsh/.zshenv': `${HEADER}AXIBOARD_ZDOTDIR="$ZDOTDIR"
[[ -n "$AXIBOARD_USER_ZDOTDIR" ]] && AXIBOARD_ZDOTDIR_WAS_SET=1
${zshUserFile('.zshenv')}`,
  'zsh/.zprofile': `${HEADER}${zshUserFile('.zprofile')}`,
  // /etc/zshrc on macOS has just put the history next to these files.
  'zsh/.zshrc': `${HEADER}if [[ "$HISTFILE" == "$AXIBOARD_ZDOTDIR/.zsh_history" ]]; then HISTFILE="\${AXIBOARD_USER_ZDOTDIR:-$HOME}/.zsh_history"; fi
${zshUserFile('.zshrc')}[[ -o login ]] || builtin source "$AXIBOARD_ZDOTDIR/finish.zsh"
`,
  'zsh/.zlogin': `${HEADER}${zshUserFile('.zlogin')}builtin source "$AXIBOARD_ZDOTDIR/finish.zsh"
`,
  'zsh/finish.zsh': ZSH_FINISH,
  'bash/bashrc': `${HEADER}if [ -r /etc/profile ]; then . /etc/profile; fi
if [ -r ~/.bash_profile ]; then . ~/.bash_profile
elif [ -r ~/.bash_login ]; then . ~/.bash_login
elif [ -r ~/.profile ]; then . ~/.profile
fi
while IFS= read -r AXIBOARD_ENV_FILE <&3; do
  if [ -f "$AXIBOARD_ENV_FILE" ]; then set -a; . "$AXIBOARD_ENV_FILE"; set +a; fi
done 3<<< "$AXIBOARD_ENV_FILES"
unset AXIBOARD_ENV_FILE AXIBOARD_ENV_FILES
`,
  'sh/env': `${HEADER}if [ -n "$AXIBOARD_USER_ENV" ]; then ENV=$AXIBOARD_USER_ENV; export ENV; [ -r "$ENV" ] && . "$ENV"; else unset ENV; fi
AXIBOARD_IFS=$IFS
IFS='
'
for AXIBOARD_ENV_FILE in $AXIBOARD_ENV_FILES; do
  IFS=$AXIBOARD_IFS
  if [ -f "$AXIBOARD_ENV_FILE" ]; then set -a; . "$AXIBOARD_ENV_FILE"; set +a; fi
done
IFS=$AXIBOARD_IFS
unset AXIBOARD_IFS AXIBOARD_ENV_FILE AXIBOARD_ENV_FILES AXIBOARD_USER_ENV
`,
};

/** Write the startup files into dir when one is missing or out of date. */
export function ensureWrappers(dir: string): string {
  for (const [rel, content] of Object.entries(WRAPPERS)) {
    const file = path.join(dir, ...rel.split('/'));
    let current: string | null = null;
    try {
      current = fs.readFileSync(file, 'utf8');
    } catch {
      // Not there, or not readable: it is written again.
    }
    if (current === content) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
  }
  return dir;
}

/**
 * A file for a terminal to source after the project's own, with the Claude
 * account chosen for the project (shell-profiles.ts claudeAccountPrefix makes
 * its text); returns its path.
 */
export function ensureAccountFile(dir: string, text: string): string {
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- names a file after its text, not a security use
  const file = path.join(dir, `claude-account-${crypto.createHash('sha1').update(text).digest('hex').slice(0, 12)}.sh`);
  const content = `# Written by Axiboard: the Claude account of the project this terminal is in.\n${text}\n`;
  let current: string | null = null;
  try {
    current = fs.readFileSync(file, 'utf8');
  } catch {
    // Not there, or not readable: it is written below.
  }
  if (current !== content) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
  }
  return file;
}

interface TerminalEnvLaunchOptions {
  wrapperDir?: string;
  env?: Record<string, string | undefined>;
  args?: string[];
  windows?: boolean;
}

interface TerminalEnvLaunch {
  args: string[];
  env: Record<string, string | undefined>;
  files: string[];
}

/** What makes a shell, known by the name of its program, read the files of `list`. */
function sourcing(base: string, list: string, { wrapperDir, env, args, slash }: { wrapperDir: string; env: Record<string, string | undefined>; args: string[]; slash: (p: string) => string }): Omit<TerminalEnvLaunch, 'files'> {
  if (base.includes('zsh')) {
    return { args, env: { ...env, ZDOTDIR: path.join(wrapperDir, 'zsh'), AXIBOARD_USER_ZDOTDIR: env.ZDOTDIR || '', AXIBOARD_ENV_FILES: list } };
  }
  if (base.includes('bash')) {
    return { args: ['--rcfile', slash(path.join(wrapperDir, 'bash', 'bashrc')), '-i'], env: { ...env, AXIBOARD_ENV_FILES: list } };
  }
  return { args, env: { ...env, ENV: slash(path.join(wrapperDir, 'sh', 'env')), AXIBOARD_USER_ENV: env.ENV || '', AXIBOARD_ENV_FILES: list } };
}

/**
 * The argv and environment of a terminal that sources `files` at the end of
 * its startup. `args` is what shellArgs gives for a terminal and `env` the
 * environment it would start with; both come back unchanged when there are
 * no files or the shell is not bash, zsh or sh. A path with a line break in it
 * cannot travel in the list and is left out.
 */
export function terminalEnvLaunch(shellPath: string, files: unknown, { wrapperDir, env = {}, args = [], windows = isWindows }: TerminalEnvLaunchOptions = {}): TerminalEnvLaunch {
  const usable = (isList(files) ? files : []).filter((file): file is string => typeof file === 'string' && !!file && !/[\r\n]/.test(file));
  if (!usable.length || !wrapperDir || !isPosixShell(shellPath)) return { args, env, files: [] };
  const slash = (p: string): string => (windows ? p.replace(/\\/g, '/') : p);
  const list = usable.map(slash).join('\n');
  return { ...sourcing(path.basename(shellPath).toLowerCase(), list, { wrapperDir, env, args, slash }), files: usable };
}
