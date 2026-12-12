// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude accounts of this computer. Claude Code keeps one account per
// folder: ~/.claude, or the one CLAUDE_CONFIG_DIR names, with its sign-in, its
// settings, its conversations, its plans and its prompt history. Every part of
// the app that reads one of those asks here where it is, and for which account.
//
// An account's id is 'default' (~/.claude, with CLAUDE_CONFIG_DIR unset) or its
// folder exactly as CLAUDE_CONFIG_DIR holds it: on macOS the name of its
// Keychain entry is a hash of that text (claude-auth.ts), so it is never
// rewritten. Setting the variable to ~/.claude is not the same as leaving it
// unset, for the same reason.
//
// The folders are learned from the sessions that use them
// (app/claude-account-watch.ts) and from the ones the user adds, and kept in
// the settings. No Electron here: the indexing worker loads it too.

import fs from 'fs';
import os from 'os';
import path from 'path';

/** The account of ~/.claude, with CLAUDE_CONFIG_DIR unset. */
export const DEFAULT_ACCOUNT = 'default';

const DIRS_KEY = 'claudeConfigDirs';
const BY_FOLDER_KEY = 'claudeAccountByFolder';

export interface ClaudeAccount {
  id: string;
  /** Its folder. */
  dir: string;
  /** The folder with the home as ~, for the screen. */
  label: string;
  signedIn: boolean;
}

/** What add() answers: the account, why it cannot be, or what to ask first. */
export type AddAccountResult =
  | { ok: true; id: string; added: boolean }
  | { ok: false; error: string; confirm?: undefined }
  | { ok: false; confirm: string; error?: undefined };

export interface ClaudeAccountsOptions {
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): unknown;
  home?: string;
  env?: Record<string, string | undefined>;
  /** Where the default account's conversations are (a test or the app may move it). */
  defaultProjectsDir?: string;
}

const realOr = (p: string): string => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const isDirectory = (p: string): boolean => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** A session's folder key → the directory of its transcripts: a name under `projectsDir` (~/.claude), or a path of another account. */
export function claudeFolderPath(projectsDir: string, folder: string): string {
  return path.isAbsolute(folder) ? folder : path.join(projectsDir, folder);
}

/** The key itself when it is another account's (its whole path), null for a name under ~/.claude/projects. */
export function otherAccountFolder(folder: string | null | undefined): string | null {
  return folder && path.isAbsolute(folder) ? folder : null;
}

// Any of these says the folder is (or was) Claude Code's.
const CLAUDE_FILES = ['.claude.json', '.credentials.json', 'settings.json', 'projects', 'CLAUDE.md', 'history.jsonl'];

export function createClaudeAccounts({ getSetting, setSetting, home = os.homedir(), env = process.env, defaultProjectsDir }: ClaudeAccountsOptions) {
  const defaultDir = path.join(home, '.claude');
  const defaultRoot = defaultProjectsDir || path.join(defaultDir, 'projects');
  const signIns = new Map<string, { stamp: string; signedIn: boolean }>();

  const savedDirs = (): string[] => {
    const saved = getSetting(DIRS_KEY);
    return Array.isArray(saved) ? saved.filter((dir): dir is string => typeof dir === 'string' && path.isAbsolute(dir)) : [];
  };

  const dirOf = (id: string): string => (id === DEFAULT_ACCOUNT ? defaultDir : id);

  /** The ids of every known account whose folder is there, the default one first, each folder once. */
  function ids(): string[] {
    const seen = new Set([realOr(defaultDir)]);
    const out = [DEFAULT_ACCOUNT];
    for (const dir of [env.CLAUDE_CONFIG_DIR, ...savedDirs()]) {
      if (!dir || !path.isAbsolute(dir) || !isDirectory(dir)) continue;
      const real = realOr(dir);
      if (seen.has(real)) continue;
      seen.add(real);
      out.push(dir);
    }
    return out;
  }

  const has = (id: unknown): id is string => typeof id === 'string' && ids().includes(id);

  function label(id: string): string {
    const dir = dirOf(id);
    const rest = path.relative(home, dir);
    return rest && !rest.startsWith('..') && !path.isAbsolute(rest) ? `~/${rest.split(path.sep).join('/')}` : dir;
  }

  /** Claude's user config: beside the default folder, inside any other. */
  const configFile = (id: string): string => (id === DEFAULT_ACCOUNT ? path.join(home, '.claude.json') : path.join(id, '.claude.json'));

  function signedIn(id: string): boolean {
    const file = configFile(id);
    let stamp: string;
    try { const stat = fs.statSync(file); stamp = `${stat.mtimeMs}:${stat.size}`; } catch { return false; }
    const known = signIns.get(file);
    if (known?.stamp === stamp) return known.signedIn;
    let value = false;
    try {
      const config = JSON.parse(fs.readFileSync(file, 'utf8')) as { oauthAccount?: unknown; primaryApiKey?: unknown } | null;
      value = !!(config?.oauthAccount || config?.primaryApiKey);
    } catch { return known?.signedIn ?? false; } // being written: what it said before
    signIns.set(file, { stamp, signedIn: value });
    return value;
  }

  const account = (id: string): ClaudeAccount => ({ id, dir: dirOf(id), label: label(id), signedIn: signedIn(id) });

  /** The known account with this folder, or null. */
  function idOfDir(dir: string): string | null {
    const real = realOr(dir);
    return ids().find(id => realOr(dirOf(id)) === real) || null;
  }

  /** The account a CLAUDE_CONFIG_DIR value stands for (empty or null: unset), remembered when it is new. */
  function remember(value: string | null | undefined): { id: string; added: boolean } {
    if (!value || !path.isAbsolute(value)) return { id: DEFAULT_ACCOUNT, added: false };
    const known = idOfDir(value);
    if (known) return { id: known, added: false };
    if (!isDirectory(value)) return { id: value, added: false }; // not an account yet, nor one to list
    setSetting(DIRS_KEY, [...savedDirs().filter(dir => dir !== value), value]);
    return { id: value, added: true };
  }

  /** Stop using a folder; its files stay. */
  function forget(id: string): void {
    setSetting(DIRS_KEY, savedDirs().filter(dir => dir !== id));
    const byFolder = (getSetting(BY_FOLDER_KEY) || {}) as Record<string, string>;
    setSetting(BY_FOLDER_KEY, Object.fromEntries(Object.entries(byFolder).filter(([, used]) => used !== id)));
  }

  /**
   * Add the folder the user wrote: ~/… or a whole path. A folder that is not
   * there is made, for this user only; one that holds something else is asked
   * about first (`confirmed` answers).
   */
  function add(text: unknown, { confirmed = false }: { confirmed?: boolean } = {}): AddAccountResult {
    const written = typeof text === 'string' ? text.trim() : '';
    if (!written) return { ok: false, error: 'Write a folder, for example ~/.claude-work' };
    if (/[\x00-\x1f\x7f]/.test(written)) return { ok: false, error: 'The folder has characters that cannot be used' };
    const expanded = written === '~' ? home : /^~[\\/]/.test(written) ? path.join(home, written.slice(2)) : written;
    if (!path.isAbsolute(expanded)) return { ok: false, error: 'Write the whole path, or one that starts with ~/' };
    const dir = path.resolve(expanded); // no trailing slash, no ..
    if (dir === path.parse(dir).root || realOr(dir) === realOr(home)) return { ok: false, error: 'Choose a folder of its own, for example ~/.claude-work' };
    const known = idOfDir(dir);
    if (known) return { ok: true, id: known, added: false };
    try {
      if (fs.existsSync(dir)) {
        if (!isDirectory(dir)) return { ok: false, error: `${label(dir)} is not a folder` };
        const entries = fs.readdirSync(dir).filter(name => name !== '.DS_Store');
        if (entries.length && !confirmed && !entries.some(name => CLAUDE_FILES.includes(name))) {
          return { ok: false, confirm: `${label(dir)} has other files in it, and none of Claude Code's. Use it for a Claude account anyway?` };
        }
      } else {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
    return { ok: true, ...remember(dir) };
  }

  /**
   * Where the conversations are, one entry for each place: accounts that share
   * one (a link) have the first one's.
   */
  function projectsRoots(): { id: string; root: string }[] {
    return each(id => (id === DEFAULT_ACCOUNT ? defaultRoot : path.join(id, 'projects'))).map(({ id, path: root }) => ({ id, root }));
  }

  /** The key of a project's folder (its encoded name) in an account: the name alone for ~/.claude, else its whole path. */
  function folderKey(id: string, encoded: string): string {
    const root = id === DEFAULT_ACCOUNT ? defaultRoot : path.join(id, 'projects');
    const real = realOr(root);
    const shared = projectsRoots().find(entry => realOr(entry.root) === real) || { id, root };
    return shared.id === DEFAULT_ACCOUNT ? encoded : path.join(shared.root, encoded);
  }

  /** The account a session's folder key belongs to. */
  function idOfFolder(folder: string | null | undefined): string {
    if (!folder || !path.isAbsolute(folder)) return DEFAULT_ACCOUNT;
    const dir = path.dirname(path.dirname(folder));
    return ids().find(id => id !== DEFAULT_ACCOUNT && path.resolve(id) === dir) || dir;
  }

  /** The account of a session that says nothing else: the app's own CLAUDE_CONFIG_DIR, else ~/.claude. */
  const fallback = (): string => (env.CLAUDE_CONFIG_DIR ? remember(env.CLAUDE_CONFIG_DIR).id : DEFAULT_ACCOUNT);

  /** The account the last session of a folder used, for what must be decided before the next one starts. */
  function lastUsedIn(cwd: string | null | undefined): string {
    const id = cwd ? ((getSetting(BY_FOLDER_KEY) || {}) as Record<string, string>)[cwd] : null;
    return has(id) ? id : fallback();
  }

  function noteUsed(cwd: string | null | undefined, id: string): void {
    if (!cwd || lastUsedIn(cwd) === id) return;
    setSetting(BY_FOLDER_KEY, { ...(getSetting(BY_FOLDER_KEY) || {}) as Record<string, string>, [cwd]: id });
  }

  /** One of each account's files or folders (`of` gives it), each place once: accounts may share it by a link. */
  function each(of: (id: string) => string): { id: string; path: string }[] {
    const seen = new Set<string>();
    return ids().map(id => ({ id, path: of(id) })).filter((entry) => {
      const real = realOr(entry.path);
      if (seen.has(real)) return false;
      seen.add(real);
      return true;
    });
  }

  return {
    each,
    ids, has, label, remember, forget, add, fallback, lastUsedIn, noteUsed, projectsRoots, folderKey, idOfFolder, configFile,
    list: (): ClaudeAccount[] => ids().map(account),
    dir: dirOf,
    /** What CLAUDE_CONFIG_DIR is for it: null to leave it unset. */
    configDir: (id: string): string | null => (id === DEFAULT_ACCOUNT ? null : id),
    plansDir: (id: string): string => path.join(dirOf(id), 'plans'),
    historyFile: (id: string): string => path.join(dirOf(id), 'history.jsonl'),
    settingsFile: (id: string): string => path.join(dirOf(id), 'settings.json'),
    statsFile: (id: string): string => path.join(dirOf(id), 'stats-cache.json'),
  };
}

export type ClaudeAccounts = ReturnType<typeof createClaudeAccounts>;
