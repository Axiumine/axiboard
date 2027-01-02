// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Saving a document a page edited (save-document). The file is written only if it is still the one that was read, whole or
// not at all, its original kept the first time; what would lose something is written only as a copy "name (edited)".
import fs from 'node:fs';
import path from 'node:path';
import type { DocumentSaveAnswer, DocumentSaveRequest } from '../../common/ipc/documents-api';
import { messageOf } from '../../common/unknown-values';
import { ownWriteAsync } from '../agent-setup/own-writes';
import { writeFileThrough } from '../atomic-write';
import { sha1Hex } from '../project-files';
import { lossesOf } from './losses';
import { keepOriginal } from './originals';

const EXTENSIONS: ReadonlySet<string> = new Set(['.pdf', '.docx', '.docm', '.dotx', '.xlsx', '.xlsm', '.xltx', '.pptx', '.pptm', '.ppsx', '.potx']);

const changed = (current: Uint8Array): DocumentSaveAnswer => ({ ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: sha1Hex(Buffer.from(current)) });

const COPY = / \(edited[ \d]{0,6}\)$/;
const MOST_COPIES = 1000;

/** `bytes` written as a new file named after `like`: "name (edited).ext", numbered while there is one. Never over a file. */
export function writeCopy(like: string, bytes: Uint8Array, suffix = 'edited'): { path: string; version: string } {
  const { dir, name, ext } = path.parse(like);
  const base = name.replace(COPY, '');
  for (let number = 1; number <= MOST_COPIES; number += 1) {
    const count = number === 1 ? '' : ` ${number}`;
    const target = path.join(dir, `${base} (${suffix}${count})${ext}`);
    try {
      fs.writeFileSync(target, bytes, { flag: 'wx' });
      return { path: target, version: sha1Hex(Buffer.from(bytes)) };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new Error('There are too many copies of this file beside it');
}

const asCopy = (file: string, bytes: Uint8Array, losses: string[]): DocumentSaveAnswer => ({ ok: true, ...writeCopy(file, bytes), copied: true, losses });

/** Over the file, once it was looked at again: it may have changed while the losses were being checked. */
function writeOver(dataDir: string, file: string, request: DocumentSaveRequest): DocumentSaveAnswer {
  const current = fs.readFileSync(file);
  if (sha1Hex(current) !== request.expectedVersion) return changed(current);
  keepOriginal(dataDir, file, current);
  // A file with other names (hard links) is written where it is, so they all stay it.
  if (fs.statSync(file).nlink > 1) fs.writeFileSync(file, request.bytes);
  else writeFileThrough(file, Buffer.from(request.bytes));
  return { ok: true, path: file, version: sha1Hex(Buffer.from(request.bytes)), copied: false, losses: [] };
}

async function save(dataDir: string, file: string, request: DocumentSaveRequest): Promise<DocumentSaveAnswer> {
  const { bytes, base, changes, password } = request;
  // A file that is gone is made again, as the editor's own save does.
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, bytes, { flag: 'wx' });
    return { ok: true, path: file, version: sha1Hex(Buffer.from(bytes)), copied: false, losses: [] };
  }
  const real = fs.realpathSync(file);
  if (request.asCopy) return asCopy(real, bytes, []);
  const current = fs.readFileSync(real);
  if (sha1Hex(current) !== request.expectedVersion) return changed(current);
  const losses = await lossesOf(path.extname(real), base, bytes, { changes, password });
  return losses.length ? asCopy(real, bytes, losses) : writeOver(dataDir, real, request);
}

export async function saveDocument(dataDir: string, request: DocumentSaveRequest): Promise<DocumentSaveAnswer> {
  try {
    const file = path.resolve(request.filePath);
    if (!EXTENSIONS.has(path.extname(file).toLowerCase())) return { ok: false, error: 'This file is not a document' };
    return await ownWriteAsync([file], () => save(dataDir, file, request));
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}

/** A file the editor made beside a document (pages taken out of it). */
export function saveDocumentBeside(filePath: string, bytes: Uint8Array): DocumentSaveAnswer {
  try {
    const file = path.resolve(filePath);
    if (!EXTENSIONS.has(path.extname(file).toLowerCase())) return { ok: false, error: 'This file is not a document' };
    return { ok: true, ...writeCopy(file, bytes, 'pages'), copied: true, losses: [] };
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}
