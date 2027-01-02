// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Lens, codebase-memory-mcp's own web page, for a paired device. It listens on this computer alone (127.0.0.1) and has no
// login, and stays so: no port is opened and none is shown to the network. The device draws the page (companion/scripts/
// lens-page), and what the page asks for comes here through the encrypted channel: this process asks the Lens, and its answer
// goes back the same way.
//
// A device gives a path and never an address: the port is that of the Lens, looked up when it was opened for a folder of a
// project, and a path that would lead anywhere else is refused. It sets no header, and no redirect is followed. Who sees the
// Lens reads every indexed project and can start and delete indexes: a paired device already types into terminals.
//
// An answer can be of many megabytes, and while one frame is on its way nothing else reaches the device: it is compressed and
// read in pieces. It is in memory alone, until it is read, a minute passes or the device goes.
import { randomUUID } from 'crypto';
import { promisify } from 'util';
import { gzip } from 'zlib';
import type { LensAnswer, LensOpened, LensPiece } from '../../shared/src/remote/dto-lens';
import { fieldsOf } from '../common/unknown-values';
import { getHandler } from './ipc-registry';
import { allow } from './remote-api';
import { fields, isInt, isPath, isString, oneOf, optional } from './remote-checks';
import type { ClientHandle } from './remote-server-client';

const PIECE_BYTES = 512 * 1024;
/** More than the map of a very large repository; what is above it is not for a phone. */
const MOST_BYTES = 64 * 1024 * 1024;
/** A page asks for a few things at once; one that never reads its answers must not fill the memory. */
const MOST_HELD = 24;
const HELD_MS = 60_000;
/** The layout of a large graph is worked out when it is asked for. */
const ANSWER_MS = 120_000;

interface Held {
  bytes: Buffer;
  timer: NodeJS.Timeout;
}
interface Opened {
  base: string;
  held: Map<string, Held>;
}

/** By device: the Lens it opened, and the answers it has still to read. */
const opened = new Map<string, Opened>();

const CLOSED = { error: 'The Lens was closed on the computer. Open it again.', isClosed: true } as const;
const errorOf = (err: unknown): string => String(fieldsOf(err).message || err);
const ask = (channel: string, ...params: unknown[]): Promise<Record<string, unknown>> => Promise.resolve(getHandler(channel)?.fn(null, ...params)).then(fieldsOf);

function drop(lens: Opened, id: string): void {
  clearTimeout(lens.held.get(id)?.timer);
  lens.held.delete(id);
}

/** The device went, or opens another: nothing of it is kept. */
export function lensGone({ device }: Pick<ClientHandle, 'device'>): void {
  const lens = opened.get(device.id);
  if (!lens) return;
  for (const id of [...lens.held.keys()]) drop(lens, id);
  opened.delete(device.id);
}

async function open(client: ClientHandle, projectId: string, folder: string, workspace?: string | null): Promise<LensOpened | { error: string }> {
  const { error, enabled, reachable, port, base, project, workspace: view } = await ask('knowledge-lens', projectId, folder, workspace ?? undefined);
  if (typeof error === 'string') return { error };
  lensGone(client);
  if (reachable === true) opened.set(client.device.id, { base: String(base), held: new Map() });
  return { enabled: enabled === true, reachable: reachable === true, port: Number(port), project: typeof project === 'string' ? project : null, workspace: String(view) };
}

async function bytesOf(answer: Response): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  let size = 0;
  const body: AsyncIterable<Uint8Array> | null = answer.body;
  for await (const piece of body ?? []) {
    size += piece.byteLength;
    if (size > MOST_BYTES) throw new Error('The answer of the Lens is too large for a device');
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

/** The first piece of an answer, and where the rest is read, for a minute, when there is more. */
function firstPiece(lens: Opened, bytes: Buffer): Pick<LensAnswer, 'id' | 'size' | 'base64'> {
  const base64 = bytes.subarray(0, PIECE_BYTES).toString('base64');
  if (bytes.length <= PIECE_BYTES) return { id: null, size: bytes.length, base64 };
  if (lens.held.size >= MOST_HELD) throw new Error('Too many answers of the Lens are waiting to be read');
  const id = randomUUID();
  const timer = setTimeout(() => drop(lens, id), HELD_MS);
  timer.unref();
  lens.held.set(id, { bytes, timer });
  return { id, size: bytes.length, base64 };
}

interface Request {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  body?: string | null;
}

async function askLens(client: ClientHandle, { method, path, body }: Request): Promise<LensAnswer | { error: string; isClosed?: true }> {
  const lens = opened.get(client.device.id);
  if (!lens) return CLOSED;
  const url = new URL(path, lens.base);
  if (url.origin !== new URL(lens.base).origin) return { error: 'Not an address of the Lens' };
  try {
    const sent = typeof body === 'string' ? { body, headers: { 'Content-Type': 'application/json' } } : {};
    const answer = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(ANSWER_MS), ...sent });
    const bytes = await promisify(gzip)(await bytesOf(answer));
    return { status: answer.status, type: answer.headers.get('content-type') ?? '', ...firstPiece(lens, bytes) };
  } catch (err) {
    return { error: `The Lens did not answer: ${errorOf(err)}` };
  }
}

function readPiece({ device }: ClientHandle, id: string, from: number): LensPiece | { error: string } {
  const lens = opened.get(device.id);
  const held = lens?.held.get(id);
  if (!lens || !held) return { error: 'This answer of the Lens is no longer there' };
  const end = from + PIECE_BYTES;
  const base64 = held.bytes.subarray(from, end).toString('base64');
  if (end >= held.bytes.length) drop(lens, id);
  return { base64 };
}

const isId = isString(200);
const isOwnPath = (v: unknown): boolean => isString(8192)(v) && /^\/(?![/\\])/.test(String(v));

allow('open-lens', [isId, isPath, optional(isString(40))], { run: open });
allow('ask-lens', [fields({ method: oneOf('GET', 'POST', 'DELETE'), path: isOwnPath, body: optional(isString(1024 * 1024)) }, ['method', 'path'])], { run: askLens });
allow('read-lens-piece', [isId, isInt(0, MOST_BYTES)], { run: readPiece });
// The port it opens is on this computer alone, as from the button of its own page, which says what it means.
allow('turn-on-lens', [], { run: () => ask('set-knowledge-config', 'ui_enabled', 'true') });
