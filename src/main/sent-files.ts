// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files devices send each other (Send, in the notification center). A copy
// of each waits on this computer, under its id, until no notification names it
// any more or a month has passed: who sent it may be offline by then, and who
// gets it downloads it when they like. A device reads only the files of what
// was sent to it, and sends only those it brought here.

import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SentFile } from '../../shared/src/notifications-model';
import type { FileChunk, SentUploadAnswer } from '../../shared/src/remote/dto-files';
import { messageOf } from '../common/unknown-values';
import { SENT_PIECE_BYTES, fileProblem } from '../../shared/src/send-model';
import { checkEntryName } from './file-management';
import { FinishedUploads, UPLOAD_INTERRUPTED, dropPart, moveIntoPlace, partFile, readPiece, writePiece } from './file-pieces';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A file sent this long ago goes, even when who got it has not downloaded it. */
export const KEEP_MS = 30 * DAY_MS;
/** One brought here and never sent (the app quit, the connection was lost) goes sooner. */
export const UNSENT_MS = DAY_MS;
const GONE = 'This file is no longer available';

/** One piece of an upload, checked by remote-sent.ts; the first says how large the file is. */
export interface SentPiece {
  upload: string;
  offset: number;
  size?: number | null;
  base64?: string | null;
  last?: boolean | null;
  abort?: boolean | null;
}

export interface SentFilesDeps {
  db: Database.Database;
  /** The folder that holds them. */
  dir: string;
  now?: () => number;
  /** How many bytes the disk of `dir` has left. */
  freeBytes?: (dir: string) => number;
  /** Where a file that cannot be removed is told; the console when none is given. */
  log?: { warn(...args: unknown[]): void };
}

interface FileRow { id: string; name: string; size: number; gone: number }

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS sent_files (
    id TEXT PRIMARY KEY,
    shareId TEXT,
    owner TEXT NOT NULL,
    name TEXT NOT NULL,
    size INTEGER NOT NULL,
    addedAt INTEGER NOT NULL,
    gone INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_sent_files_share ON sent_files(shareId);
`;

function prepareAll(db: Database.Database) {
  return {
    insert: db.prepare<[string, string, string, number, number]>('INSERT INTO sent_files (id, owner, name, size, addedAt) VALUES (?, ?, ?, ?, ?)'),
    unsent: db.prepare<[string, string], FileRow>('SELECT id, name, size, gone FROM sent_files WHERE id = ? AND owner = ? AND shareId IS NULL'),
    send: db.prepare<[string, number, string]>('UPDATE sent_files SET shareId = ?, addedAt = ? WHERE id = ?'),
    ofShare: db.prepare<[string], FileRow>('SELECT id, name, size, gone FROM sent_files WHERE shareId = ? ORDER BY rowid'),
    sentTo: db.prepare<[string, string], FileRow>(`
      SELECT f.id, f.name, f.size, f.gone FROM sent_files f JOIN notifications n ON n.shareId = f.shareId WHERE f.id = ? AND n.target = ?
    `),
    unnamed: db.prepare<[], { id: string }>(`
      SELECT id FROM sent_files WHERE shareId IS NOT NULL AND shareId NOT IN (SELECT shareId FROM notifications WHERE shareId IS NOT NULL)
    `),
    neverSent: db.prepare<[number], { id: string }>('SELECT id FROM sent_files WHERE shareId IS NULL AND addedAt <= ?'),
    old: db.prepare<[number], { id: string }>('SELECT id FROM sent_files WHERE shareId IS NOT NULL AND gone = 0 AND addedAt <= ?'),
    markGone: db.prepare<[string]>('UPDATE sent_files SET gone = 1 WHERE id = ?'),
    remove: db.prepare<[string]>('DELETE FROM sent_files WHERE id = ?'),
  };
}

const sentFileOf = ({ id, name, size, gone }: FileRow): SentFile => ({ id, name, size, ...(gone ? { gone: true } : {}) });

function freeBytesOf(dir: string): number {
  const { bavail, bsize } = fs.statfsSync(dir);
  return bavail * bsize;
}

export class SentFiles {
  readonly #db: Database.Database;
  readonly #dir: string;
  readonly #now: () => number;
  readonly #freeBytes: (dir: string) => number;
  readonly #log: { warn(...args: unknown[]): void };
  readonly #finished = new FinishedUploads<SentUploadAnswer>();
  #prepared: ReturnType<typeof prepareAll> | null = null;

  constructor({ db, dir, now = Date.now, freeBytes = freeBytesOf, log = console }: SentFilesDeps) {
    this.#db = db;
    this.#dir = dir;
    this.#now = now;
    this.#freeBytes = freeBytes;
    this.#log = log;
  }

  /** One piece of a file a device brings here; `file` in the answer to the last. */
  take(owner: string, name: string, piece: SentPiece): SentUploadAnswer {
    try {
      const { upload, offset } = piece;
      if (piece.abort) {
        dropPart(this.#dir, upload);
        return { ok: true };
      }
      const finished = this.#finished.get(upload);
      if (finished) return finished;
      const data = Buffer.from(piece.base64 ?? '', 'base64');
      // Room for all of it is asked for once: after that, part of it is on the disk.
      const problem = offset === 0 ? this.#refusal(name, Math.max(piece.size ?? 0, data.length)) : fileProblem({ name, size: offset + data.length });
      if (problem) {
        dropPart(this.#dir, upload);
        return { ok: false, error: problem };
      }
      const received = writePiece(this.#dir, { upload, offset, data });
      if (received === null) return { ok: false, error: UPLOAD_INTERRUPTED };
      if (!piece.last) return { ok: true, received };
      const file = this.#add(owner, name, received);
      moveIntoPlace(partFile(this.#dir, upload), this.#place(file.id));
      const answer = { ok: true, received, file };
      this.#finished.keep(upload, answer);
      return answer;
    } catch (err) {
      return { ok: false, error: messageOf(err) };
    }
  }

  /** A copy of a file of this computer, as it is now; on a disk that can, it takes no room until one of the two changes. */
  async copyIn(owner: string, source: string): Promise<SentFile> {
    const name = path.basename(source);
    const stat = await fs.promises.stat(source);
    if (!stat.isFile()) throw new Error(`${name} is not a file`);
    const problem = this.#refusal(name, stat.size);
    if (problem) throw new Error(problem);
    const file = this.#add(owner, name, stat.size);
    try {
      await fs.promises.copyFile(source, this.#place(file.id), fs.constants.COPYFILE_FICLONE);
    } catch (err) {
      this.drop([file.id]);
      throw err;
    }
    return file;
  }

  /** Puts files their owner brought here, and has not sent yet, in one share; null when one of them is not. */
  send(ids: readonly string[], owner: string, shareId: string): SentFile[] | null {
    const rows = [...new Set(ids)].map(id => this.#stmts.unsent.get(id, owner));
    if (!rows.every(row => row !== undefined)) return null;
    const at = this.#now();
    for (const { id } of rows) this.#stmts.send.run(shareId, at, id);
    return rows.map(sentFileOf);
  }

  ofShare(shareId: string): SentFile[] {
    return this.#stmts.ofShare.all(shareId).map(sentFileOf);
  }

  /** Where a file sent to `device` is, and its name; null for any other, and once it is gone. */
  find(id: string, device: string): { file: string; name: string } | null {
    const row = this.#stmts.sentTo.get(id, device);
    return row && !row.gone ? { file: this.#place(row.id), name: row.name } : null;
  }

  /** A piece of a file sent to `device`, for it to download. */
  read(id: string, device: string, offset: number): FileChunk {
    const found = this.find(id, device);
    if (!found) return { ok: false, error: GONE };
    try {
      return readPiece(found.file, offset, SENT_PIECE_BYTES);
    } catch {
      return { ok: false, error: GONE };
    }
  }

  /** Files brought here that will not be sent. One that cannot be removed now stays listed, for the next sweep. */
  drop(ids: readonly string[]): void {
    for (const id of ids) {
      if (this.#removeFile(id)) this.#stmts.remove.run(id);
    }
  }

  /** The files no notification names any more go with the last that did. */
  clean(): void {
    this.drop(this.#stmts.unnamed.all().map(row => row.id));
  }

  /** The files sent a month ago go, and what never was sent; the notifications stay, and say that theirs are gone. */
  expire(): void {
    const now = this.#now();
    this.drop(this.#stmts.neverSent.all(now - UNSENT_MS).map(row => row.id));
    for (const { id } of this.#stmts.old.all(now - KEEP_MS)) {
      if (this.#removeFile(id)) this.#stmts.markGone.run(id);
    }
  }

  /** Made when first asked for: they read the table of the notifications too, which its own store makes. */
  get #stmts(): ReturnType<typeof prepareAll> {
    if (!this.#prepared) {
      this.#db.exec(SCHEMA);
      this.#prepared = prepareAll(this.#db);
    }
    return this.#prepared;
  }

  #place(id: string): string {
    return path.join(this.#dir, id);
  }

  /**
   * Takes a file off the disk. A file another program holds open (Windows says
   * EBUSY or EPERM) cannot go now: that is told, false is answered, and the
   * caller keeps its record so that the next sweep tries again, and the sweep
   * goes on with the other files.
   */
  #removeFile(id: string): boolean {
    try {
      fs.rmSync(this.#place(id), { force: true });
      return true;
    } catch (err) {
      this.#log.warn('[sent-files] a file could not be removed, it stays for the next sweep', id, messageOf(err));
      return false;
    }
  }

  /** In the table before it is in the folder: one that gets no further is found, and goes (expire). */
  #add(owner: string, name: string, size: number): SentFile {
    checkEntryName(name);
    const id = randomUUID();
    this.#stmts.insert.run(id, owner, name, size, this.#now());
    return { id, name, size };
  }

  /** Why a file cannot come in; '' when it can. */
  #refusal(name: string, size: number): string {
    checkEntryName(name);
    fs.mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
    return fileProblem({ name, size }) || (size > this.#freeBytes(this.#dir) ? `There is no room on the computer for ${name}` : '');
  }
}
