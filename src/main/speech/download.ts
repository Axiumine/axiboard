// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Downloads one speech model: gigabytes, on a connection that may drop and in
// an app that may be closed on the way. What arrives goes to a file beside the
// target, which takes the name only once its SHA-256 is right. After a dropped
// connection that file stays, and the next download goes on from its end; what
// can never become the model (a wrong file, a full disk) is thrown away.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sizeText } from '../../common/size-text';
import { codeOf, fieldsIn, messageOf } from '../../common/unknown-values';

/** offline: the network failed on the way; refused: the server answered no; damaged: not the file of the catalog. */
type DownloadFailure = 'offline' | 'refused' | 'damaged' | 'disk-full' | 'cancelled';

export class DownloadError extends Error {
  readonly code: DownloadFailure;
  /** For a full disk: how many bytes the download needs, and how many there are. */
  readonly needed: number | null;
  readonly free: number | null;

  constructor(code: DownloadFailure, message: string, { needed = null, free = null, cause }: { needed?: number | null; free?: number | null; cause?: unknown } = {}) {
    super(message, { cause });
    this.name = 'DownloadError';
    this.code = code;
    this.needed = needed;
    this.free = free;
  }
}

export interface DownloadStep {
  phase: 'downloading' | 'checking';
  bytes: number;
}

interface DownloadRequest {
  address: string;
  /** Where the file goes once it is right. */
  target: string;
  bytes: number;
  sha256: string;
  signal: AbortSignal;
  onProgress: (step: DownloadStep) => void;
}

export interface DownloadDeps {
  fetchImpl: (address: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
  freeBytes: (dir: string) => number;
  /** How long a connection may say nothing before it counts as dropped. */
  stallMs: number;
}

/** What is left free for the rest of the computer: a disk filled to the last byte stops every app, the database first. */
const SPARE_BYTES = 500_000_000;
const FULL = new Set(['ENOSPC', 'EDQUOT']);

/** The file a download is written to until it is whole. */
export const partOf = (target: string): string => `${target}.part`;

const isFull = (err: unknown): boolean => FULL.has(codeOf(err) ?? '');

/** The size of a file, 0 when it is not there. */
export function sizeOf(file: string): number {
  return fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
}

const cancelled = (): DownloadError => new DownloadError('cancelled', 'The download was cancelled');

function checkRoom(request: DownloadRequest, have: number, freeBytes: DownloadDeps['freeBytes']): void {
  const needed = request.bytes - have + SPARE_BYTES;
  const free = freeBytes(path.dirname(request.target));
  if (free < needed) throw new DownloadError('disk-full', `There is not enough room on the disk: the download needs ${sizeText(needed)}, and ${sizeText(free)} are free`, { needed, free });
}

/** Whether an answer goes on from `from`, as asked. */
const goesOnFrom = (response: Response, from: number): boolean => response.status === 206 && String(response.headers.get('content-range')).startsWith(`bytes ${from}-`);

/** One connection to the server: its answer, given up when it says nothing for too long. */
class Connection {
  private readonly stalled = new AbortController();
  private readonly request: DownloadRequest;
  private readonly deps: DownloadDeps;
  private timer: NodeJS.Timeout | undefined;

  constructor(request: DownloadRequest, deps: DownloadDeps) {
    this.request = request;
    this.deps = deps;
  }

  private heard(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.stalled.abort();
    }, this.deps.stallMs);
  }

  open(from: number): Promise<Response> {
    this.heard();
    return this.deps.fetchImpl(this.request.address, {
      headers: { 'User-Agent': 'axiboard', ...(from > 0 ? { Range: `bytes=${from}-` } : {}) },
      signal: AbortSignal.any([this.request.signal, this.stalled.signal]),
    });
  }

  async *chunks(response: Response): AsyncGenerator<Uint8Array, void, undefined> {
    const body: AsyncIterable<Uint8Array, void, undefined> | null = response.body;
    if (!body) return;
    for await (const chunk of body) {
      this.heard();
      yield chunk;
    }
  }

  close(): void {
    clearTimeout(this.timer);
    // An answer that is not read to its end would keep its connection open.
    this.stalled.abort();
  }
}

/** Write what comes after the `from` bytes that are there. The file ends whole, or this throws. */
async function write(request: DownloadRequest, from: number, chunks: AsyncIterable<Uint8Array, void, undefined>): Promise<void> {
  const part = await fs.promises.open(partOf(request.target), from > 0 ? 'a' : 'w');
  let bytes = from;
  try {
    for await (const chunk of chunks) {
      bytes += chunk.byteLength;
      if (bytes > request.bytes) throw new DownloadError('damaged', 'The server sent more than the model');
      await part.appendFile(chunk);
      request.onProgress({ phase: 'downloading', bytes });
    }
    await part.sync();
  } finally {
    await part.close();
  }
  if (bytes < request.bytes) throw new DownloadError('offline', `The connection ended after ${bytes} of ${request.bytes} bytes`);
}

/** Get what is missing after `have` bytes; false when the server cannot go on from there. */
async function receive(request: DownloadRequest, have: number, deps: DownloadDeps): Promise<boolean> {
  const connection = new Connection(request, deps);
  try {
    const response = await connection.open(have);
    if (response.status === 416 || (response.status === 206 && !goesOnFrom(response, have))) return false;
    if (!response.ok) throw new DownloadError('refused', `The server answered ${response.status}`);
    await write(request, response.status === 206 ? have : 0, connection.chunks(response));
    return true;
  } finally {
    connection.close();
  }
}

/** The SHA-256 of a file, read a piece at a time. */
export async function sha256Of(file: string, signal?: AbortSignal): Promise<string> {
  const hash = crypto.createHash('sha256');
  const chunks: AsyncIterable<Buffer, void, undefined> = fs.createReadStream(file, { highWaterMark: 1024 * 1024, ...(signal ? { signal } : {}) });
  for await (const chunk of chunks) hash.update(chunk);
  return hash.digest('hex');
}

/** What a failure means to the user, and whether the part is of any use after it. */
function explained(err: unknown, request: DownloadRequest): unknown {
  if (request.signal.aborted) return cancelled();
  if (err instanceof DownloadError) return err;
  if (isFull(err)) return new DownloadError('disk-full', 'The disk filled up during the download', { cause: err });
  // The disk's errors have a system call; the rest is the network's (fetch, or the end of its body).
  if (fieldsIn(err).syscall !== undefined) return err;
  return new DownloadError('offline', `The download stopped: ${messageOf(err)}`, { cause: err });
}

const isUseless = (err: unknown): boolean => err instanceof DownloadError && (err.code === 'damaged' || err.code === 'disk-full');

async function complete(request: DownloadRequest, deps: DownloadDeps): Promise<void> {
  const part = partOf(request.target);
  let have = sizeOf(part);
  if (have > request.bytes) have = 0;
  if (have < request.bytes) {
    checkRoom(request, have, deps.freeBytes);
    const received = await receive(request, have, deps);
    if (!received) await receive(request, 0, deps);
  }
  request.onProgress({ phase: 'checking', bytes: request.bytes });
  if ((await sha256Of(part, request.signal)) !== request.sha256) throw new DownloadError('damaged', 'What came is not the model of the catalog');
  fs.renameSync(part, request.target);
}

/** Download a model to `request.target`, going on from what an earlier download left. It throws a DownloadError, or the disk's own. */
export async function download(request: DownloadRequest, deps: DownloadDeps): Promise<void> {
  if (request.signal.aborted) throw cancelled();
  fs.mkdirSync(path.dirname(request.target), { recursive: true });
  try {
    await complete(request, deps);
  } catch (err) {
    const why = explained(err, request);
    if (isUseless(why)) fs.rmSync(partOf(request.target), { force: true });
    throw why;
  }
}
