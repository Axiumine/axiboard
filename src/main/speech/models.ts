// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech models on this computer, in a folder of their own under the app's
// data: which engines are there, downloading one (one at a time, whoever asks),
// cancelling, deleting. The files say what is there, so an app closed halfway
// finds its part again; only what is under way and the last failure are kept in
// memory. The voice detector comes with the first engine and goes with the last.
import fs from 'node:fs';
import path from 'node:path';
import { messageOf } from '../../common/unknown-values';
import { addressOf, ENGINES, filesOf, storedName } from './catalog';
import type { ModelFile, SpeechEngine } from './catalog';
import { download, DownloadError, partOf, sha256Of, sizeOf } from './download';
import type { DownloadDeps, DownloadStep } from './download';

/** missing: nothing of it; partial: some of it, to go on with; waiting: another one is being downloaded. */
type EngineState = 'missing' | 'partial' | 'waiting' | DownloadStep['phase'] | 'ready';

/** Why the last download of an engine failed. `needed` and `free` are bytes, for a full disk. */
interface EngineFailure { code: DownloadError['code'] | 'failed'; message: string; needed: number | null; free: number | null }

export interface EngineStatus {
  id: string;
  state: EngineState;
  bytes: number;
  totalBytes: number;
  error: EngineFailure | null;
}

/** What this needs of an engine of the catalog. */
type StoredEngine = Pick<SpeechEngine, 'id' | 'file'>;

interface StoredCatalog {
  engines: readonly StoredEngine[];
  filesOf: (engine: StoredEngine) => ModelFile[];
  addressOf: (file: ModelFile) => string;
}

export interface SpeechModelsDeps extends DownloadDeps {
  dir: string;
  /** Something of the list changed: at each step, and at each hundredth of a download. */
  onChange: () => void;
  catalog?: StoredCatalog;
}

interface Job {
  controller: AbortController;
  /** Whether what came is thrown away when it stops: the user cancelled it, and did not only close the app. */
  discard: boolean;
  state: 'waiting' | DownloadStep['phase'];
  bytes: number;
  done: Promise<void>;
}

/** A file this folder is given: the app's own, never one that somebody put there. */
const OWN_FILE = /^[0-9a-f]{8}-.+\.gguf(\.part)?$/;

const totalOf = (files: readonly ModelFile[]): number => files.reduce((sum, file) => sum + file.bytes, 0);

function failureOf(err: unknown): EngineFailure {
  if (err instanceof DownloadError) return { code: err.code, message: err.message, needed: err.needed, free: err.free };
  return { code: 'failed', message: messageOf(err), needed: null, free: null };
}

export class SpeechModels {
  private readonly deps: SpeechModelsDeps;
  private readonly catalog: StoredCatalog;
  private readonly jobs = new Map<string, Job>();
  private readonly failures = new Map<string, EngineFailure>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(deps: SpeechModelsDeps) {
    this.deps = deps;
    this.catalog = deps.catalog ?? { engines: ENGINES, filesOf, addressOf };
  }

  list(): EngineStatus[] {
    return this.catalog.engines.map((engine) => this.statusOf(engine.id));
  }

  statusOf(id: string): EngineStatus {
    const engine = this.engineOf(id);
    const files = this.catalog.filesOf(engine);
    const totalBytes = totalOf(files);
    const status = { id, totalBytes, error: this.failures.get(id) ?? null };
    const job = this.jobs.get(id);
    if (job) return { ...status, state: job.state, bytes: job.bytes };
    if (files.every((file) => this.has(file))) return { ...status, state: 'ready', bytes: totalBytes };
    if (!this.holdsSomeOf(engine)) return { ...status, state: 'missing', bytes: 0 };
    const bytes = files.reduce((sum, file) => sum + (this.has(file) ? file.bytes : sizeOf(partOf(this.placeOf(file)))), 0);
    return { ...status, state: 'partial', bytes };
  }

  /** Where the files of an engine are, or null while they are not all there. */
  pathsOf(id: string): { engine: string; detector: string } | null {
    const engine = this.engineOf(id);
    const files = this.catalog.filesOf(engine);
    const detector = files.find((file) => file !== engine.file);
    if (!detector || !files.every((file) => this.has(file))) return null;
    return { detector: this.placeOf(detector), engine: this.placeOf(engine.file) };
  }

  /** Download an engine, or join its download when there is one. It rejects with what stopped it. */
  async download(id: string): Promise<void> {
    const engine = this.engineOf(id);
    const running = this.jobs.get(id);
    if (running) return running.done;
    const job: Job = { controller: new AbortController(), discard: false, state: 'waiting', bytes: 0, done: Promise.resolve() };
    job.done = this.last.then(() => this.perform(engine, job));
    this.last = job.done.catch(() => { /* the one who asked is told */ });
    this.jobs.set(id, job);
    this.failures.delete(id);
    this.deps.onChange();
    return job.done;
  }

  /** Stop the download of an engine and throw away what came of it, now or earlier. */
  cancel(id: string): void {
    const engine = this.engineOf(id);
    const job = this.jobs.get(id);
    this.failures.delete(id);
    if (job) {
      job.discard = true;
      // From now on the engine can be asked for again: that download waits for this one to end.
      this.jobs.delete(id);
      job.controller.abort();
    }
    // One that runs is still writing its part, and throws it away as it ends.
    if (!job || job.state === 'waiting') this.throwAwayPart(engine);
    this.deps.onChange();
  }

  /** Delete an engine. Nothing may be reading it: Windows does not delete a file that is open. */
  remove(id: string): void {
    this.cancel(id);
    fs.rmSync(this.placeOf(this.engineOf(id).file), { force: true });
    this.tidy();
    this.deps.onChange();
  }

  /** Whether the files of an engine are still the catalog's; one that is not is deleted. It reads them whole: for an engine that did not start. */
  async isIntact(id: string): Promise<boolean> {
    const engine = this.engineOf(id);
    if (!this.pathsOf(id)) return false;
    let intact = true;
    for (const file of this.catalog.filesOf(engine)) {
      if (await sha256Of(this.placeOf(file)) === file.sha256) continue;
      fs.rmSync(this.placeOf(file), { force: true });
      intact = false;
    }
    if (!intact) {
      this.failures.set(id, { code: 'damaged', message: 'The model was damaged on the disk: download it again', needed: null, free: null });
      this.deps.onChange();
    }
    return intact;
  }

  /** The app is closing: every download stops, and what came of it stays for the next time. */
  close(): void {
    for (const job of this.jobs.values()) job.controller.abort();
  }

  private engineOf(id: string): StoredEngine {
    const engine = this.catalog.engines.find((one) => one.id === id);
    if (!engine) throw new Error(`There is no dictation engine called ${id}`);
    return engine;
  }

  private readonly placeOf = (file: ModelFile): string => path.join(this.deps.dir, storedName(file));

  private has(file: ModelFile): boolean {
    return sizeOf(this.placeOf(file)) === file.bytes;
  }

  private holdsSomeOf(engine: StoredEngine): boolean {
    return this.has(engine.file) || sizeOf(partOf(this.placeOf(engine.file))) > 0;
  }

  private async perform(engine: StoredEngine, job: Job): Promise<void> {
    try {
      let before = 0;
      for (const file of this.catalog.filesOf(engine)) {
        if (!this.has(file)) await this.fetchFile(file, job, before);
        before += file.bytes;
      }
      this.removeOldVersions();
    } catch (err) {
      if (job.discard) this.throwAwayPart(engine);
      else if (!job.controller.signal.aborted) this.failures.set(engine.id, failureOf(err));
      throw err;
    } finally {
      if (this.jobs.get(engine.id) === job) this.jobs.delete(engine.id);
      this.deps.onChange();
    }
  }

  private fetchFile(file: ModelFile, job: Job, before: number): Promise<void> {
    let shown = '';
    const onProgress = (step: DownloadStep): void => {
      job.state = step.phase;
      job.bytes = before + step.bytes;
      const now = `${step.phase} ${Math.floor(step.bytes * 100 / file.bytes)}`;
      if (now === shown) return;
      shown = now;
      this.deps.onChange();
    };
    const request = { address: this.catalog.addressOf(file), target: this.placeOf(file), bytes: file.bytes, sha256: file.sha256, signal: job.controller.signal, onProgress };
    return download(request, this.deps);
  }

  private throwAwayPart(engine: StoredEngine): void {
    fs.rmSync(partOf(this.placeOf(engine.file)), { force: true });
    this.tidy();
  }

  /** What the engines share (the voice detector) goes when none of them is there, or on its way. */
  private tidy(): void {
    const { engines } = this.catalog;
    if (this.jobs.size > 0 || engines.some((engine) => this.holdsSomeOf(engine))) return;
    for (const engine of engines) {
      for (const file of this.catalog.filesOf(engine)) {
        fs.rmSync(this.placeOf(file), { force: true });
        fs.rmSync(partOf(this.placeOf(file)), { force: true });
      }
    }
  }

  /** Files of a catalog before this one, whose engines have their new version now or are gone. */
  private removeOldVersions(): void {
    const known = new Set(this.catalog.engines.flatMap((engine) => this.catalog.filesOf(engine)).flatMap((file) => [storedName(file), partOf(storedName(file))]));
    for (const name of fs.readdirSync(this.deps.dir)) {
      if (OWN_FILE.test(name) && !known.has(name)) fs.rmSync(path.join(this.deps.dir, name), { force: true });
    }
  }
}
