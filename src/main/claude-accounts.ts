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
import { fieldsOf, messageOf, isList } from '../common/unknown-values';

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
export type AddAccountResult = { ok: true; id: string; added: boolean } | { ok: false; error: string; confirm?: undefined } | { ok: false; confirm: string; error?: undefined };

export interface ClaudeAccountsOptions {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => unknown;
  home?: string;
  env?: Record<string, string | undefined>;
  /** Where the default account's conversations are (a test or the app may move it). */
  defaultProjectsDir?: string;
}

const realOr = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};
const isDirectory = (p: string): boolean => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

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

/** Where an account's folder is, and what the settings hold of the accounts. */
interface Places {
  getSetting: ClaudeAccountsOptions['getSetting'];
  setSetting: ClaudeAccountsOptions['setSetting'];
  home: string;
  env: Record<string, string | undefined>;
  defaultDir: string;
  defaultRoot: string;
}

const dirIn = ({ defaultDir }: Places, id: string): string => (id === DEFAULT_ACCOUNT ? defaultDir : id);
const rootIn = ({ defaultRoot }: Places, id: string): string => (id === DEFAULT_ACCOUNT ? defaultRoot : path.join(id, 'projects'));
const accountsByFolder = ({ getSetting }: Places): Record<string, unknown> => fieldsOf(getSetting(BY_FOLDER_KEY));

function savedDirs({ getSetting }: Places): string[] {
  const saved = getSetting(DIRS_KEY);
  return isList(saved) ? saved.filter((dir): dir is string => typeof dir === 'string' && path.isAbsolute(dir)) : [];
}

/** The ids of every known account whose folder is there, the default one first, each folder once. */
function idsOf(places: Places): string[] {
  const seen = new Set([realOr(places.defaultDir)]);
  const out = [DEFAULT_ACCOUNT];
  for (const dir of [places.env.CLAUDE_CONFIG_DIR, ...savedDirs(places)]) {
    if (!dir || !path.isAbsolute(dir) || !isDirectory(dir)) continue;
    const real = realOr(dir);
    if (seen.has(real)) continue;
    seen.add(real);
    out.push(dir);
  }
  return out;
}

function labelOf(places: Places, id: string): string {
  const dir = dirIn(places, id);
  const rest = path.relative(places.home, dir);
  return rest && !rest.startsWith('..') && !path.isAbsolute(rest) ? `~/${rest.split(path.sep).join('/')}` : dir;
}

/** Whether each account is signed in, read again only when its config file changed. */
function createSignIns(configFile: (id: string) => string): (id: string) => boolean {
  const signIns = new Map<string, { stamp: string; signedIn: boolean }>();
  return function signedIn(id: string): boolean {
    const file = configFile(id);
    let stamp: string;
    try {
      const stat = fs.statSync(file);
      stamp = `${stat.mtimeMs}:${stat.size}`;
    } catch {
      return false;
    }
    const known = signIns.get(file);
    if (known?.stamp === stamp) return known.signedIn;
    let value: boolean;
    try {
      const config = JSON.parse(fs.readFileSync(file, 'utf8')) as { oauthAccount?: unknown; primaryApiKey?: unknown } | null;
      value = !!(config?.oauthAccount || config?.primaryApiKey);
    } catch {
      return known?.signedIn ?? false;
    } // being written: what it said before
    signIns.set(file, { stamp, signedIn: value });
    return value;
  };
}

/** The accounts that are known: found by their folder, remembered and forgotten. */
function createRegistry(places: Places) {
  const { setSetting } = places;

  /** The known account with this folder, or null. */
  function idOfDir(dir: string): string | null {
    const real = realOr(dir);
    return idsOf(places).find((id) => realOr(dirIn(places, id)) === real) || null;
  }

  /** The account a CLAUDE_CONFIG_DIR value stands for (empty or null: unset), remembered when it is new. */
  function remember(value: string | null | undefined): { id: string; added: boolean } {
    if (!value || !path.isAbsolute(value)) return { id: DEFAULT_ACCOUNT, added: false };
    const known = idOfDir(value);
    if (known) return { id: known, added: false };
    if (!isDirectory(value)) return { id: value, added: false }; // not an account yet, nor one to list
    setSetting(DIRS_KEY, [...savedDirs(places).filter((dir) => dir !== value), value]);
    return { id: value, added: true };
  }

  /** Stop using a folder; its files stay. */
  function forget(id: string): void {
    setSetting(
      DIRS_KEY,
      savedDirs(places).filter((dir) => dir !== id),
    );
    setSetting(BY_FOLDER_KEY, Object.fromEntries(Object.entries(accountsByFolder(places)).filter(([, used]) => used !== id)));
  }

  return { idOfDir, remember, forget };
}

type Registry = ReturnType<typeof createRegistry>;

/** `~` and `~/…` as the user writes them. */
function expandHome(written: string, home: string): string {
  if (written === '~') return home;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, two characters, with nothing repeated
  return /^~[\\/]/.test(written) ? path.join(home, written.slice(2)) : written;
}

/** The folder the user wrote, as a whole path, or why it cannot be an account's. */
function writtenFolder(text: unknown, home: string): { dir: string } | { error: string } {
  const written = typeof text === 'string' ? text.trim() : '';
  if (!written) return { error: 'Write a folder, for example ~/.claude-work' };
  // eslint-disable-next-line no-control-regex -- the control characters are what is looked for
  if (/[\x00-\x1f\x7f]/.test(written)) return { error: 'The folder has characters that cannot be used' };
  const expanded = expandHome(written, home);
  if (!path.isAbsolute(expanded)) return { error: 'Write the whole path, or one that starts with ~/' };
  const dir = path.resolve(expanded); // no trailing slash, no ..
  if (dir === path.parse(dir).root || realOr(dir) === realOr(home)) return { error: 'Choose a folder of its own, for example ~/.claude-work' };
  return { dir };
}

/** Makes the folder ready for an account: null when it is, else why not or what to ask first. */
function prepareFolder(dir: string, confirmed: boolean, label: () => string): AddAccountResult | null {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      return null;
    }
    if (!isDirectory(dir)) return { ok: false, error: `${label()} is not a folder` };
    const entries = fs.readdirSync(dir).filter((name) => name !== '.DS_Store');
    if (entries.length && !confirmed && !entries.some((name) => CLAUDE_FILES.includes(name))) {
      return { ok: false, confirm: `${label()} has other files in it, and none of Claude Code's. Use it for a Claude account anyway?` };
    }
    return null;
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}

/**
 * Add the folder the user wrote: ~/… or a whole path. A folder that is not
 * there is made, for this user only; one that holds something else is asked
 * about first (`confirmed` answers).
 */
function createAdd(places: Places, { idOfDir, remember }: Registry) {
  return function add(text: unknown, { confirmed = false }: { confirmed?: boolean } = {}): AddAccountResult {
    const folder = writtenFolder(text, places.home);
    if ('error' in folder) return { ok: false, error: folder.error };
    const { dir } = folder;
    const known = idOfDir(dir);
    if (known) return { ok: true, id: known, added: false };
    return prepareFolder(dir, confirmed, () => labelOf(places, dir)) ?? { ok: true, ...remember(dir) };
  };
}

/** One of each account's files or folders (`of` gives it), each place once: accounts may share it by a link. */
function eachOf(places: Places, of: (id: string) => string): { id: string; path: string }[] {
  const seen = new Set<string>();
  return idsOf(places)
    .map((id) => ({ id, path: of(id) }))
    .filter((entry) => {
      const real = realOr(entry.path);
      if (seen.has(real)) return false;
      seen.add(real);
      return true;
    });
}

/** Where the conversations of the accounts are, and whose a folder of them is. */
function createRoots(places: Places) {
  /**
   * Where the conversations are, one entry for each place: accounts that share
   * one (a link) have the first one's.
   */
  function projectsRoots(): { id: string; root: string }[] {
    return eachOf(places, (id) => rootIn(places, id)).map(({ id, path: root }) => ({ id, root }));
  }

  /** The key of a project's folder (its encoded name) in an account: the name alone for ~/.claude, else its whole path. */
  function folderKey(id: string, encoded: string): string {
    const root = rootIn(places, id);
    const real = realOr(root);
    const shared = projectsRoots().find((entry) => realOr(entry.root) === real) || { id, root };
    return shared.id === DEFAULT_ACCOUNT ? encoded : path.join(shared.root, encoded);
  }

  /** The account a session's folder key belongs to. */
  function idOfFolder(folder: string | null | undefined): string {
    if (!folder || !path.isAbsolute(folder)) return DEFAULT_ACCOUNT;
    const dir = path.dirname(path.dirname(folder));
    return idsOf(places).find((id) => id !== DEFAULT_ACCOUNT && path.resolve(id) === dir) || dir;
  }

  return { projectsRoots, folderKey, idOfFolder };
}

/** The account a session starts with when nothing names one, and the one each folder used last. */
function createLastUsed(places: Places, remember: Registry['remember'], has: (id: unknown) => id is string) {
  /** The account of a session that says nothing else: the app's own CLAUDE_CONFIG_DIR, else ~/.claude. */
  const fallback = (): string => (places.env.CLAUDE_CONFIG_DIR ? remember(places.env.CLAUDE_CONFIG_DIR).id : DEFAULT_ACCOUNT);

  /** The account the last session of a folder used, for what must be decided before the next one starts. */
  function lastUsedIn(cwd: string | null | undefined): string {
    const id = cwd ? accountsByFolder(places)[cwd] : null;
    return has(id) ? id : fallback();
  }

  function noteUsed(cwd: string | null | undefined, id: string): void {
    if (!cwd || lastUsedIn(cwd) === id) return;
    places.setSetting(BY_FOLDER_KEY, { ...accountsByFolder(places), [cwd]: id });
  }

  return { fallback, lastUsedIn, noteUsed };
}

export function createClaudeAccounts({ getSetting, setSetting, home = os.homedir(), env = process.env, defaultProjectsDir }: ClaudeAccountsOptions) {
  const defaultDir = path.join(home, '.claude');
  const places: Places = { getSetting, setSetting, home, env, defaultDir, defaultRoot: defaultProjectsDir || path.join(defaultDir, 'projects') };

  const ids = (): string[] => idsOf(places);
  const has = (id: unknown): id is string => typeof id === 'string' && ids().includes(id);
  const dirOf = (id: string): string => dirIn(places, id);
  const label = (id: string): string => labelOf(places, id);
  const each = (of: (id: string) => string): { id: string; path: string }[] => eachOf(places, of);
  /** Claude's user config: beside the default folder, inside any other. */
  const configFile = (id: string): string => (id === DEFAULT_ACCOUNT ? path.join(home, '.claude.json') : path.join(id, '.claude.json'));
  const signedIn = createSignIns(configFile);
  const account = (id: string): ClaudeAccount => ({ id, dir: dirOf(id), label: label(id), signedIn: signedIn(id) });

  const registry = createRegistry(places);
  const { remember, forget } = registry;

  return {
    each,
    ids,
    has,
    label,
    remember,
    forget,
    configFile,
    add: createAdd(places, registry),
    ...createLastUsed(places, remember, has),
    ...createRoots(places),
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
