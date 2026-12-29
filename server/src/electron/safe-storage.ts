// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Electron's `safeStorage`, the asynchronous side that secret-box.ts uses, with a key of its own in the data folder:
// AES-256-GCM, the key in a file only its user can read. It protects a copy of the database, not against the same user.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from './app';

const CIPHER = 'aes-256-gcm';
/** Says who sealed a value: the desktop app's are sealed with the system's keychain, and do not open here. */
const MARK = Buffer.from('axs1');
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const NOT_HERE = 'This secret was not sealed by Axiboard Server with this data folder: save it again.';

function isCode(err: unknown, code: string): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === code;
}

/** The key, made the first time it is needed. */
function readKey(file: string): Buffer {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, randomBytes(KEY_BYTES), { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (!isCode(err, 'EEXIST')) throw err;
    fs.chmodSync(file, 0o600);
  }
  const key = fs.readFileSync(file);
  if (key.length !== KEY_BYTES) throw new Error(`${file} is not a key: move it away and save the secrets again.`);
  return key;
}

const key = (): Buffer => readKey(path.join(app.getPath('userData'), 'secret.key'));

function encrypt(text: string): Buffer {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, key(), nonce);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([MARK, nonce, cipher.getAuthTag(), body]);
}

function decrypt(data: Buffer): string {
  const tagAt = MARK.length + NONCE_BYTES;
  if (data.length < tagAt + TAG_BYTES || !data.subarray(0, MARK.length).equals(MARK)) throw new Error(NOT_HERE);
  const decipher = createDecipheriv(CIPHER, key(), data.subarray(MARK.length, tagAt), { authTagLength: TAG_BYTES });
  decipher.setAuthTag(data.subarray(tagAt, tagAt + TAG_BYTES));
  try {
    return Buffer.concat([decipher.update(data.subarray(tagAt + TAG_BYTES)), decipher.final()]).toString('utf8');
  } catch {
    throw new Error(NOT_HERE);
  }
}

export const safeStorage = {
  isAsyncEncryptionAvailable: (): Promise<boolean> => Promise.resolve(true),
  // A throw is a rejection, as of Electron's.
  encryptStringAsync: (text: string): Promise<Buffer> => Promise.resolve().then(() => encrypt(text)),
  decryptStringAsync: (data: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }> => Promise.resolve().then(() => ({ result: decrypt(data), shouldReEncrypt: false })),
};
