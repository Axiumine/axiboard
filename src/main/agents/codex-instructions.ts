// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The developer instructions a Codex session would have without its agent. `-c developer_instructions` covers the ones of
// the configuration and does not add to them, so they are read here and the agent's text goes after them. Only the files
// that count for that session are read: its profile, the .codex/config.toml of a trusted project, its CODEX_HOME and the
// system's file. Of these, only that key and the trust of the project are looked at, and neither is ever written down.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'smol-toml';
import { codeOf, fieldsOf } from '../../common/unknown-values';

const SYSTEM_CONFIG = '/etc/codex/config.toml';
const PROFILE_NAME = /^[\w.-]+$/;

interface ConfigLog {
  warn(...args: unknown[]): void;
}

/** Where the files are read from; a test gives its own. */
export interface ConfigIo {
  readFile?: (file: string) => string;
  exists?: (file: string) => boolean;
  realpath?: (file: string) => string;
}

type Io = Required<ConfigIo> & { log: ConfigLog };

const ioOf = ({ readFile = (file) => fs.readFileSync(file, 'utf8'), exists = fs.existsSync, realpath = fs.realpathSync }: ConfigIo, log: ConfigLog): Io => ({ readFile, exists, realpath, log });

/** The words of the custom arguments, without their quotes. */
function wordsOf(customArgs: string): string[] {
  const words: string[] = [];
  let next = 0;
  for (const piece of customArgs.matchAll(/"[^"]*"|'[^']*'|[^\s"']+/g)) {
    const text = piece[0].replace(/^(["'])(.*)\1$/s, '$2');
    // Pieces that touch are one word, as a shell reads them.
    if (words.length && piece.index === next) words.push(words.splice(-1).join('') + text);
    else words.push(text);
    next = piece.index + piece[0].length;
  }
  return words;
}

/** What a word gives an option joined to it: `--name=value`, or `-nvalue` and `-n=value` for a short one. */
function joinedValue(word: string, name: string): string | null {
  if (name.startsWith('--')) return word.startsWith(`${name}=`) ? word.slice(name.length + 1) : null;
  return word.length > name.length && word.startsWith(name) ? word.slice(name.length).replace(/^=/, '') : null;
}

/** The value the arguments give an option, the last one winning, joined to its name or as the next word. */
function optionIn(words: readonly string[], names: readonly string[]): string | null {
  let value: string | null = null;
  words.forEach((word, at) => {
    if (names.includes(word)) value = words[at + 1] ?? value;
    for (const name of names) value = joinedValue(word, name) ?? value;
  });
  return value;
}

// --- Which CODEX_HOME the session has ---

export interface CodexHomeQuestion {
  /** What the session's process gets before its shell runs. */
  env: Record<string, string | undefined>;
  /** The local.sh files its shell sources. */
  envFiles: readonly string[];
  /** What runs in front of the command. */
  preLaunchCmd: string;
  cwd: string;
  home?: string;
}

const ASSIGNED_LINE = /^CODEX_HOME=("[^"]*"|'[^']*'|[^\s;#]*)/;
const ASSIGNED_WORD = /(?:^|[\s;&|])CODEX_HOME=("[^"]*"|'[^']*'|[^\s;&|]*)/;

/** The text a shell assignment gives, when it can be told without a shell; null when it cannot. */
function literalOf(assigned: string, home: string): string | null {
  const value = assigned.replace(/^(["'])(.*)\1$/, '$2');
  if (assigned.startsWith("'")) return value;
  const expanded = value.replace(/^(~|\$HOME|\$\{HOME\})(?=$|\/)/, () => home);
  return /[$`\\]/.test(expanded) ? null : expanded;
}

function assignedInFiles(files: readonly string[], io: Io): string | undefined {
  let assigned: string | undefined;
  for (const file of files) {
    try {
      for (const line of io.readFile(file).split('\n'))
        assigned =
          ASSIGNED_LINE.exec(
            line
              .trim()
              .replace(/^export /, '')
              .trimStart(),
          )?.[1] ?? assigned;
    } catch (err) {
      // The session starts without a file it cannot read, and so does Codex.
      io.log.warn(`[agents] ${file} could not be read (${String(codeOf(err))})`);
    }
  }
  return assigned;
}

/** The CODEX_HOME of the session, or null when only its shell could tell. */
export function codexHomeOf({ env, envFiles, preLaunchCmd, cwd, home = os.homedir() }: CodexHomeQuestion, log: ConfigLog, io: ConfigIo = {}): string | null {
  const assigned = ASSIGNED_WORD.exec(preLaunchCmd)?.[1] ?? assignedInFiles(envFiles, ioOf(io, log));
  const value = assigned === undefined ? (env.CODEX_HOME ?? '') : literalOf(assigned, home);
  if (value === null) return null;
  return value ? path.resolve(cwd, value) : path.join(home, '.codex');
}

// --- The configuration ---

/** A file of the configuration: what it holds, nothing when it is not there, null when it cannot be read. */
function configIn(file: string, io: Io): Record<string, unknown> | null {
  try {
    return fieldsOf(parse(io.readFile(file)));
  } catch (err) {
    const code = codeOf(err);
    if (code === 'ENOENT' || code === 'ENOTDIR') return {};
    // Never the message: it quotes the file.
    io.log.warn(`[agents] ${file} could not be read (${code ?? 'not TOML'})`);
    return null;
  }
}

/** The folders Codex takes a project's configuration from, the closest first, and the root of the project. */
function projectDirs(cwd: string, io: Io): { dirs: string[]; root: string } {
  const dirs: string[] = [];
  let dir = cwd;
  for (;;) {
    dirs.push(dir);
    if (io.exists(path.join(dir, '.git'))) return { dirs, root: dir };
    const up = path.dirname(dir);
    // No repository: only the folder itself.
    if (up === dir) return { dirs: [cwd], root: cwd };
    dir = up;
  }
}

/** The checkout a linked worktree belongs to, or null: trust is given to it. */
function mainCheckout(root: string, io: Io): string | null {
  try {
    const gitdir = /^gitdir:(.+)$/m.exec(io.readFile(path.join(root, '.git')))?.[1]?.trim();
    const at = gitdir ? path.resolve(root, gitdir).split(`${path.sep}.git${path.sep}worktrees${path.sep}`) : [];
    return at.length === 2 ? String(at[0]) : null;
  } catch {
    return null; // .git is a folder: the checkout is the main one
  }
}

function realOr(file: string, io: Io): string {
  try {
    return io.realpath(file);
  } catch {
    return file;
  }
}

/** Whether the user trusts a folder: what says so first, of the folder, its project and its main checkout. */
function isTrusted(projects: unknown, candidates: readonly (string | null)[], io: Io): boolean {
  for (const candidate of candidates) {
    if (!candidate) continue;
    for (const folder of [candidate, realOr(candidate, io)]) {
      const level = fieldsOf(fieldsOf(projects)[folder]).trust_level;
      if (level !== undefined) return level === 'trusted';
    }
  }
  return false;
}

export interface CodexConfigQuestion {
  cwd: string;
  codexHome: string;
  customArgs: string;
  system?: string;
}

/** The project's configuration files that Codex reads, the closest first. */
function projectFiles({ cwd, codexHome }: CodexConfigQuestion, projects: unknown, io: Io): string[] {
  const { dirs, root } = projectDirs(cwd, io);
  const main = mainCheckout(root, io);
  return dirs.filter((dir) => path.join(dir, '.codex') !== codexHome && isTrusted(projects, [dir, root, main], io)).map((dir) => path.join(dir, '.codex', 'config.toml'));
}

/** The files that may give the instructions, the strongest first; `null` stands for the one of CODEX_HOME. */
function sourcesOf(question: CodexConfigQuestion, words: readonly string[], projects: unknown, io: Io): (string | null)[] {
  const asked = optionIn(words, ['--cd', '-C']);
  const at = asked ? { ...question, cwd: path.resolve(question.cwd, asked) } : question;
  const profile = optionIn(words, ['--profile', '-p']);
  const profileFile = profile && PROFILE_NAME.test(profile) ? [path.join(at.codexHome, `${profile}.config.toml`)] : [];
  return [...profileFile, ...projectFiles(at, projects, io), null, at.system ?? SYSTEM_CONFIG];
}

/**
 * The developer instructions in force for a session without its agent: `text` is undefined when no file gives any. Null
 * when a file that counts cannot be read: its text must not be covered, so it is not replaced.
 */
export function userInstructions(question: CodexConfigQuestion, log: ConfigLog, io: ConfigIo = {}): { text: string | undefined } | null {
  const files = ioOf(io, log);
  const own = configIn(path.join(question.codexHome, 'config.toml'), files);
  if (!own) return null;
  for (const file of sourcesOf(question, wordsOf(question.customArgs), own.projects, files)) {
    const config = file === null ? own : configIn(file, files);
    if (!config) return null;
    const text = config.developer_instructions;
    if (typeof text === 'string') return { text };
  }
  return { text: undefined };
}

/** The user's text and then the agent's, without what makes Codex read the value as it is written, escapes and all. */
export function mergedInstructions(user: string | undefined, agent: string): string {
  const merged = user?.trim() ? `${user}\n\n${agent}` : agent;
  // A round trip through UTF-8 makes a lone surrogate the replacement character.
  return Buffer.from(merged, 'utf8').toString('utf8').replaceAll('\u007f', '');
}
