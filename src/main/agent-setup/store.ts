// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the database keeps of each project folder's agent setup: for every file,
// the accepted entries (`base`) and the fingerprint of the last version the user
// was told about (`told`). The key of the fingerprints stays out of the database,
// so that a row alone does not let a short secret be guessed.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Database } from 'better-sqlite3';
import { codeOf, fieldsOf, isList } from '../../common/unknown-values';
import type { SetupEntry } from './compare';
import type { Hash } from './mask';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_setup (
    projectId TEXT NOT NULL, folder TEXT NOT NULL, files TEXT NOT NULL,
    PRIMARY KEY (projectId, folder));`;
const KEY_FILE = 'agent-setup.key';
const KEY_BYTES = 32;

export interface SetupFile {
  base: SetupEntry[];
  told: string;
}

export interface SetupStore {
  /** By folder, then by the path of the file in it. A folder with no row is not there. */
  read(projectId: string): Map<string, Map<string, SetupFile>>;
  /** Every row, of every project. */
  all(): { projectId: string; folder: string; files: Map<string, SetupFile> }[];
  save(projectId: string, folder: string, files: Map<string, SetupFile>): void;
  remove(projectId: string, folder: string): void;
  clear(): void;
}

function storedKey(file: string): Buffer | null {
  try {
    const key = fs.readFileSync(file);
    return key.length === KEY_BYTES ? key : null;
  } catch (err) {
    // A key that is there and cannot be read is not replaced: every file would seem changed.
    if (codeOf(err) === 'ENOENT') return null;
    throw err;
  }
}

function newKey(file: string): Buffer {
  const key = crypto.randomBytes(KEY_BYTES);
  fs.writeFileSync(file, key, { mode: 0o600 });
  // A file that was already there keeps its mode.
  fs.chmodSync(file, 0o600);
  return key;
}

/** The fingerprint function of this computer, its key made the first time. */
export function setupHash(dataDir: string): Hash {
  const file = path.join(dataDir, KEY_FILE);
  const secret = storedKey(file) ?? newKey(file);
  return (original) => crypto.createHmac('sha256', secret).update(original).digest('hex');
}

function entryOf(value: unknown): SetupEntry[] {
  const { h, n, t } = fieldsOf(value);
  if (typeof h !== 'string' || typeof n !== 'number') return [];
  return [{ h, n, ...(typeof t === 'string' ? { t } : {}) }];
}

/** A row nothing can be read from holds no file, so every file of the folder is told again. */
function filesOf(text: string): Map<string, SetupFile> {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* not JSON: no file */
  }
  return new Map(
    Object.entries(fieldsOf(parsed)).map(([name, value]) => {
      const { base, told } = fieldsOf(value);
      return [name, { base: isList(base) ? base.flatMap(entryOf) : [], told: typeof told === 'string' ? told : '' }];
    }),
  );
}

export function createSetupStore(database: Database): SetupStore {
  database.exec(SCHEMA);
  return {
    read(projectId) {
      const rows = database.prepare<[string], { folder: string; files: string }>('SELECT folder, files FROM agent_setup WHERE projectId = ?').all(projectId);
      return new Map(rows.map((row) => [row.folder, filesOf(row.files)]));
    },
    all() {
      const rows = database.prepare<[], { projectId: string; folder: string; files: string }>('SELECT projectId, folder, files FROM agent_setup').all();
      return rows.map((row) => ({ ...row, files: filesOf(row.files) }));
    },
    save(projectId, folder, files) {
      database.prepare('INSERT OR REPLACE INTO agent_setup (projectId, folder, files) VALUES (?, ?, ?)').run(projectId, folder, JSON.stringify(Object.fromEntries(files)));
    },
    remove(projectId, folder) {
      database.prepare('DELETE FROM agent_setup WHERE projectId = ? AND folder = ?').run(projectId, folder);
    },
    clear() {
      database.prepare('DELETE FROM agent_setup').run();
    },
  };
}

/** What goes with a project that is deleted; the table may never have been made. */
export function forgetAgentSetup(database: Database, projectId: string): void {
  database.exec(SCHEMA);
  database.prepare('DELETE FROM agent_setup WHERE projectId = ?').run(projectId);
}
