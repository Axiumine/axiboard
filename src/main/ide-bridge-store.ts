// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the IDE bridge keeps on disk (ide-bridge-server.ts): its servers, their lock files and who it is.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fieldsOf, isList } from '../common/unknown-values';
import type { BridgeInfo, SavedServer } from './ide-bridge-protocol';

/** Write a file only this user can read, whole or not at all. */
export function writePrivately(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    try {
      fs.fchmodSync(fd, 0o600);
      fs.writeFileSync(fd, data);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
  } catch (err) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      /* The first error is the one that counts. */
    }
    throw err;
  }
}

export function sameSecret(a: unknown, b: string): boolean {
  if (typeof a !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** Remove the file that says where this bridge is, unless another one wrote it meanwhile. */
export function removeInfo(file: string, secret: string): void {
  try {
    const info = JSON.parse(fs.readFileSync(file, 'utf8')) as BridgeInfo;
    if (sameSecret(info.secret, secret)) fs.rmSync(file, { force: true });
  } catch {
    /* No file, or not one of a bridge. */
  }
}

function isSaved(value: unknown): value is SavedServer {
  const v = fieldsOf(value);
  return typeof v.key === 'string' && typeof v.port === 'number' && Number.isInteger(v.port) && v.port > 0 && v.port < 65536 && typeof v.token === 'string' && v.token.length > 0 && isList(v.folders) && v.folders.every((f) => typeof f === 'string');
}

export function createStore(stateFile: string, ideDir: string) {
  const lockPath = (port: number) => path.join(ideDir, `${port}.lock`);

  function save(servers: SavedServer[]): void {
    if (!servers.length) {
      fs.rmSync(stateFile, { force: true });
      return;
    }
    const saved: SavedServer[] = servers.map(({ key, port, token, folders }) => ({ key, port, token, folders }));
    writePrivately(stateFile, JSON.stringify(saved));
  }

  function read(): SavedServer[] {
    try {
      const list: unknown = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      return isList(list) ? list.filter(isSaved) : [];
    } catch {
      return [];
    }
  }

  function writeLock(server: SavedServer): void {
    const lock = { pid: process.pid, workspaceFolders: server.folders, ideName: 'Axiboard', transport: 'ws', runningInWindows: false, authToken: server.token };
    writePrivately(lockPath(server.port), JSON.stringify(lock));
  }

  /** Remove a port's lock file, if it is still this server's (another IDE may have the port by now). */
  function removeLock(server: SavedServer): void {
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath(server.port), 'utf8')) as { authToken?: unknown };
      if (lock.authToken === server.token) fs.unlinkSync(lockPath(server.port));
    } catch {
      /* No lock file, or not one that can be read: not this server's. */
    }
  }

  return {
    save,
    read,
    clear: () => {
      fs.rmSync(stateFile, { force: true });
    },
    writeLock,
    removeLock,
  };
}

export type BridgeStore = ReturnType<typeof createStore>;
