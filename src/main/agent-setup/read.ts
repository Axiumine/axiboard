// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reads the files of a project's folders that say what its agents run.
import fs from 'fs';
import path from 'path';
import { codeOf } from '../../common/unknown-values';
import { ENV_SKIP_DIRS } from '../env-files';
import { isInside, realOrResolved } from '../real-path';
import type { SetupEntry } from './compare';
import { scriptEntries } from './mask';
import type { Hash } from './mask';
import { jsonEntries } from './mask-json';
import { shellEntries } from './mask-shell';

/** Above this a file is not read line by line; above the second, not even for its fingerprint. */
const MAX_COMPARED = 64 * 1024;
const MAX_HASHED = 1024 * 1024;
const MAX_FILES = 50;
const MAX_DEPTH = 3;
/** Past this many files of a folder of scripts the walk stops: the further ones are only named together. */
const MAX_WALKED = 500;
/** What a system or Python makes by itself: nobody's script. */
const MADE_FOLDERS = new Set([...ENV_SKIP_DIRS, '__pycache__']);
const MADE_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
const SCRIPT_DIRS = ['.claude/hooks', '.opencode/plugin', '.opencode/plugins'];
const SETTINGS_KEYS = ['hooks', 'statusLine', 'apiKeyHelper', 'env'];

type Reading = (content: string, hash: Hash) => SetupEntry[];
const json =
  (only: readonly string[] | null): Reading =>
  (content, hash) =>
    jsonEntries(content, hash, only);

const FILES: Array<[string, Reading]> = [
  ['local.sh', shellEntries],
  ['.mcp.json', json(null)],
  ['.claude/settings.json', json(SETTINGS_KEYS)],
  ['.claude/settings.local.json', json(SETTINGS_KEYS)],
  ['.codex/hooks.json', json(null)],
  ...['opencode.json', 'opencode.jsonc', '.opencode/opencode.json', '.opencode/opencode.jsonc'].map((name): [string, Reading] => [name, json(['plugin'])]),
];

/** The files looked at by their name, beside those of the script folders. */
export const SETUP_FILES: readonly string[] = FILES.map(([name]) => name);

export interface FolderSetup {
  /** The entries of each file that says something, by its path from the folder, with slashes. */
  files: Map<string, SetupEntry[]>;
  /** Files and folders that are there and could not be read: what was known of them still holds. */
  unread: string[];
}

export interface SetupReader {
  /** Null when the folder is not there. A file named in `closed` is not opened: it is one of the unread. */
  read(folder: string, closed?: readonly string[]): FolderSetup | null;
  clear(): void;
}

interface Cached {
  stamp: string;
  entries: SetupEntry[];
}

const isAbsent = (err: unknown): boolean => codeOf(err) === 'ENOENT' || codeOf(err) === 'ENOTDIR';

/** The project folder, then each attached one, once each whatever path leads to it. */
export function setupFolders(root: string, attached: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const folder of [root, ...attached]) {
    const real = realOrResolved(folder);
    if (!seen.has(real)) seen.set(real, folder);
  }
  return [...seen.values()];
}

/** A file's entries: line by line when it is a small text, one for the whole of it when not. */
function entriesOf(file: string, stat: fs.Stats, reading: Reading, hash: Hash): SetupEntry[] {
  const content = stat.size > MAX_HASHED ? null : fs.readFileSync(file);
  if (content && content.length <= MAX_COMPARED && !content.includes(0)) return reading(content.toString('utf8').replace(/^\uFEFF/, ''), hash);
  const whole = content ? content.toString('base64') : `${stat.size} ${stat.mtimeMs}`;
  return [{ h: hash(whole), n: 0, t: 'too large to compare' }];
}

interface Script {
  name: string;
  link: boolean;
}

/** One folder being read. */
class FolderReading {
  readonly setup: FolderSetup = { files: new Map(), unread: [] };
  private readonly folder: string;
  private readonly hash: Hash;
  private readonly cache: Map<string, Cached>;

  constructor(folder: string, hash: Hash, cache: Map<string, Cached>) {
    this.folder = folder;
    this.hash = hash;
    this.cache = cache;
  }

  file(name: string, reading: Reading): void {
    const file = path.join(this.folder, name);
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile()) return;
      const stamp = `${stat.mtimeMs} ${stat.ctimeMs} ${stat.size}`;
      let cached = this.cache.get(file);
      if (cached?.stamp !== stamp) cached = { stamp, entries: entriesOf(file, stat, reading, this.hash) };
      this.cache.set(file, cached);
      this.keep(name, cached.entries);
    } catch (err) {
      if (!isAbsent(err)) this.setup.unread.push(name);
    }
  }

  private keep(name: string, entries: SetupEntry[]): void {
    if (entries.length) this.setup.files.set(name, entries);
  }

  /** The files below a folder of scripts, by name; a link is not followed, only where it leads is kept. */
  scripts(dir: string): void {
    const real = realOrResolved(path.join(this.folder, dir));
    // Led out of the folder by a link: what is there is not the project's, only where it leads is kept.
    if (!isInside(real, realOrResolved(this.folder))) {
      this.keep(`${dir}/`, [{ h: this.hash(`link ${real}`), n: 0, t: 'a link' }]);
      return;
    }
    const found: Script[] = [];
    this.walk(dir, 1, found);
    for (const { name, link } of found.slice(0, MAX_FILES)) {
      if (link) this.link(name);
      else this.file(name, scriptEntries);
    }
    const more = found.slice(MAX_FILES).map(({ name }) => name);
    if (more.length) this.keep(`${dir}/`, [{ h: this.hash(more.join('\n')), n: 0, t: `more than ${MAX_FILES} files` }]);
  }

  private link(name: string): void {
    try {
      this.keep(name, [{ h: this.hash(`link ${fs.readlinkSync(path.join(this.folder, name))}`), n: 0, t: 'a link' }]);
    } catch (err) {
      if (!isAbsent(err)) this.setup.unread.push(name);
    }
  }

  private walk(dir: string, depth: number, found: Script[]): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(this.folder, dir), { withFileTypes: true });
    } catch (err) {
      if (!isAbsent(err)) this.setup.unread.push(`${dir}/`);
      return;
    }
    entries.sort((a, b) => Number(a.name > b.name) - Number(a.name < b.name));
    for (const entry of entries) {
      if (found.length >= MAX_WALKED) return;
      const name = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH && !MADE_FOLDERS.has(entry.name)) this.walk(name, depth + 1, found);
        // What is neither a file nor a link is dropped when it is read.
      } else if (!MADE_FILES.has(entry.name)) found.push({ name, link: entry.isSymbolicLink() });
    }
  }
}

function isFolder(folder: string): boolean {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

/** A reader that keeps what it read of a file until the file changes. */
export function createSetupReader(hash: Hash): SetupReader {
  const cache = new Map<string, Cached>();
  return {
    read(folder, closed = []) {
      if (!isFolder(folder)) return null;
      const reading = new FolderReading(folder, hash, cache);
      reading.setup.unread.push(...closed);
      for (const [name, how] of FILES) if (!closed.includes(name)) reading.file(name, how);
      for (const dir of SCRIPT_DIRS) reading.scripts(dir);
      return reading.setup;
    },
    clear: () => cache.clear(),
  };
}
