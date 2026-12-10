// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Generative UIs agents showed with show_ui, one JSON file each in
// <data dir>/genui/<id>.json (the data dir is db.ts's: AXIBOARD_DATA_DIR, else ~/.axiboard).
// A window opens one by its id (`axiboard-ui://<id>` in the chat or the terminal), so
// the file outlives the session's tool call but not for long: prune() runs at the app's start.

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { GenUiRecord } from '../common/genui-types';

const ID_LENGTH = 10;
const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const ID_PATTERN = /^[A-Za-z0-9]{10}$/;
export const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_RECORDS = 500;

/** The folder of the records. Read at each call, so a test can set AXIBOARD_DATA_DIR late. */
function genUiDir(): string {
  const dataDir = process.env.AXIBOARD_DATA_DIR ? path.resolve(process.env.AXIBOARD_DATA_DIR) : path.join(os.homedir(), '.axiboard');
  return path.join(dataDir, 'genui');
}

export const isGenUiId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

/** A new id: 10 characters drawn evenly from the 62 (a byte over 247 is thrown away, so none is likelier). */
function newId(): string {
  let id = '';
  while (id.length < ID_LENGTH) {
    for (const byte of crypto.randomBytes(ID_LENGTH * 2)) {
      if (byte < 248 && id.length < ID_LENGTH) id += ID_ALPHABET[byte % ID_ALPHABET.length];
    }
  }
  return id;
}

/** Keeps a new record: the id is made here, and no file is ever replaced. */
export function save(input: { sessionId: string; projectId: string | null; title: string; source: string }): GenUiRecord {
  const dir = genUiDir();
  fs.mkdirSync(dir, { recursive: true });
  for (;;) {
    const record: GenUiRecord = { id: newId(), sessionId: input.sessionId, projectId: input.projectId, title: input.title, source: input.source, createdAt: Date.now() };
    try {
      fs.writeFileSync(path.join(dir, `${record.id}.json`), JSON.stringify(record), { flag: 'wx' });
      return record;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
}

function isRecord(value: unknown, id: string): value is GenUiRecord {
  const record = value as Partial<GenUiRecord> | null;
  return !!record && typeof record === 'object' && record.id === id
    && typeof record.sessionId === 'string' && (record.projectId === null || typeof record.projectId === 'string')
    && typeof record.title === 'string' && typeof record.source === 'string' && typeof record.createdAt === 'number';
}

/** The record with that id, or null: an id that is not 10 letters and digits never reaches the disk. */
export function get(id: unknown): GenUiRecord | null {
  if (!isGenUiId(id)) return null;
  try {
    const record: unknown = JSON.parse(fs.readFileSync(path.join(genUiDir(), `${id}.json`), 'utf8'));
    return isRecord(record, id) ? record : null;
  } catch {
    return null;
  }
}

/** Deletes the records older than 30 days, then the oldest beyond the newest 500. Returns how many. */
export function prune(now: number = Date.now()): number {
  const dir = genUiDir();
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return 0;
  }
  const files: { file: string; time: number }[] = [];
  for (const name of names) {
    if (!name.endsWith('.json') || !isGenUiId(name.slice(0, -5))) continue;
    try {
      files.push({ file: path.join(dir, name), time: fs.statSync(path.join(dir, name)).mtimeMs });
    } catch { /* gone already */ }
  }
  files.sort((a, b) => b.time - a.time);
  let removed = 0;
  files.forEach(({ file, time }, index) => {
    if (now - time <= MAX_AGE_MS && index < MAX_RECORDS) return;
    try {
      fs.unlinkSync(file);
      removed += 1;
    } catch { /* it stays until the next start */ }
  });
  return removed;
}
