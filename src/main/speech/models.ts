// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech models on this computer, in a folder of their own under the app's
// data: which engines are there, downloading one (one at a time, whoever asks),
// cancelling, deleting. The files say what is there, so an app closed halfway
// finds its part again; only what is under way and the last failure are kept in
// memory. The voice detector comes with the first engine and goes with the last.
//
// A model that another app of the computer has is used where it is (other-apps.ts):
// of that one, only the voice detector is ever downloaded, and nothing is deleted.
import fs from 'node:fs';
import path from 'node:path';
import type { StoredFile } from '../../common/stored-file';
import { messageOf } from '../../common/unknown-values';
import { addressOf, ENGINES, ownFilesOf, storedName, VOICE_DETECTOR } from './catalog';
import type { ModelFile, SpeechEngine } from './catalog';
import { download, DownloadError, partOf, sha256Of, sizeOf } from './download';
import type { DownloadDeps, DownloadStep } from './download';
import { foundEngines, sharedFile } from './other-apps';
import type { OtherApp, Shared } from './other-apps';

/** missing: nothing of it; partial: some of it, to go on with; waiting: another one is being downloaded. */
type EngineState = 'missing' | 'partial' | 'waiting' | DownloadStep['phase'] | 'ready';

/** Why the last download of an engine failed. `needed` and `free` are bytes, for a full disk. */
interface EngineFailure {
  code: DownloadError['code'] | 'failed';
  message: string;
  needed: number | null;
  free: number | null;
}

export interface EngineStatus {
  id: string;
  state: EngineState;
  bytes: number;
  totalBytes: number;
  error: EngineFailure | null;
  /** What there is of it on the disk, without the voice detector, which every engine shares. */
  files: StoredFile[];
  /** It is another app's, and is used where that app keeps it. `toDownload`: what is missing to use it, in bytes. */
  sharedBy?: { app: string; toDownload: number };
}

/** What this needs of an engine of the catalog. */
type StoredEngine = Pick<SpeechEngine, 'id' | 'file' | 'tinyAsr'>;

/** An engine, and where another app has it, when it is not here. One without a file of the catalog is only ever another app's. */
type Engine = (StoredEngine & { shared: null }) | (StoredEngine & { shared: Shared }) | { id: string; file: null; shared: Shared };

/** Where the files of an engine are. `tinyAsr`: what TinyASR needs beside its model. */
interface EnginePaths {
  engine: string;
  detector: string;
  tinyAsr?: { voice: string; languages: string };
}

interface StoredCatalog {
  engines: readonly StoredEngine[];
  detector: ModelFile;
  addressOf: (file: ModelFile) => string;
}

export interface SpeechModelsDeps extends DownloadDeps {
  dir: string;
  /** The other apps of this computer that keep the same models. */
  otherApps?: readonly OtherApp[];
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
const OWN_FILE = /^[0-9a-f]{8}-.+\.(gguf|gz)(\.part)?$/;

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
  /** Those of another app that did not load. */
  private readonly refused = new Set<string>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(deps: SpeechModelsDeps) {
    this.deps = deps;
    this.catalog = deps.catalog ?? { engines: ENGINES, detector: VOICE_DETECTOR, addressOf };
  }

  list(): EngineStatus[] {
    return [...this.catalog.engines, ...this.found()].map(({ id }) => this.statusOf(id));
  }

  statusOf(id: string): EngineStatus {
    const engine = this.engineOf(id);
    if (engine.shared) return this.statusOfShared(engine, engine.shared);
    const own = ownFilesOf(engine);
    const files = [this.catalog.detector, ...own];
    const totalBytes = totalOf(files);
    const status = { id, totalBytes, error: this.failures.get(id) ?? null, files: own.flatMap(this.storedAs) };
    const job = this.jobs.get(id);
    if (job) return { ...status, state: job.state, bytes: job.bytes };
    if (files.every((file) => this.has(file))) return { ...status, state: 'ready', bytes: totalBytes };
    if (!this.holdsSomeOf(engine)) return { ...status, state: 'missing', bytes: 0 };
    const bytes = files.reduce((sum, file) => sum + (this.has(file) ? file.bytes : sizeOf(partOf(this.placeOf(file)))), 0);
    return { ...status, state: 'partial', bytes };
  }

  /** Where the files of an engine are, or null while they are not all there. */
  pathsOf(id: string): EnginePaths | null {
    const engine = this.engineOf(id);
    if (!this.has(this.catalog.detector) || (engine.shared ? this.refused.has(id) : !this.isWhole(engine))) return null;
    const detector = this.placeOf(this.catalog.detector);
    if (engine.shared) return { detector, engine: engine.shared.at };
    const { file, tinyAsr } = engine;
    return { detector, engine: this.placeOf(file), ...(tinyAsr && { tinyAsr: { voice: this.placeOf(tinyAsr.voice), languages: this.placeOf(tinyAsr.languages) } }) };
  }

  /** The voice detector that every engine needs, or null while it is not here. */
  detector(): StoredFile | null {
    return this.storedAs(this.catalog.detector)[0] ?? null;
  }

  /** Download an engine, or what is missing to use another app's; or join its download when there is one. It rejects with what stopped it. */
  async download(id: string): Promise<void> {
    const engine = this.engineOf(id);
    const running = this.jobs.get(id);
    if (running) return running.done;
    const job: Job = { controller: new AbortController(), discard: false, state: 'waiting', bytes: 0, done: Promise.resolve() };
    job.done = this.last.then(() => this.perform(engine, job));
    this.last = job.done.catch(() => {
      /* the one who asked is told */
    });
    this.jobs.set(id, job);
    this.failures.delete(id);
    // One with no file to download in its place is given another try.
    if (!engine.file) this.refused.delete(id);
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
    if (engine.file && (!job || job.state === 'waiting')) this.throwAwayParts(engine);
    this.deps.onChange();
  }

  /** Delete an engine that is here. Nothing may be reading it: Windows does not delete a file that is open. */
  remove(id: string): void {
    const engine = this.engineOf(id);
    if (engine.shared) throw new Error(`${engine.shared.app} keeps this model: delete it there`);
    this.cancel(id);
    for (const file of ownFilesOf(engine)) fs.rmSync(this.placeOf(file), { force: true });
    this.tidy();
    this.deps.onChange();
  }

  /** Whether the files of an engine are still the catalog's; one that is not is deleted, and another app's is left alone and not used again. It reads them whole: for an engine that did not start. */
  async isIntact(id: string): Promise<boolean> {
    const engine = this.engineOf(id);
    if (!this.pathsOf(id)) return false;
    let intact = true;
    for (const file of this.neededBy(engine)) {
      if ((await sha256Of(this.placeOf(file))) === file.sha256) continue;
      fs.rmSync(this.placeOf(file), { force: true });
      intact = false;
    }
    if (!intact) {
      this.failures.set(id, { code: 'damaged', message: 'The model was damaged on the disk: download it again', needed: null, free: null });
      this.deps.onChange();
    }
    if (intact && engine.shared) this.refuse(engine, engine.shared.app);
    return intact;
  }

  /** The app is closing: every download stops, and what came of it stays for the next time. */
  close(): void {
    for (const job of this.jobs.values()) job.controller.abort();
  }

  private readonly found = (): { id: string; file: null; shared: Shared }[] => foundEngines(this.deps.otherApps ?? []).map(({ id, shared }) => ({ id, file: null, shared }));

  private engineOf(id: string): Engine {
    const stored = this.catalog.engines.find((one) => one.id === id);
    if (stored) {
      const isLooked = !this.has(stored.file) && !this.refused.has(id);
      const shared = isLooked ? sharedFile(this.deps.otherApps ?? [], stored.file) : null;
      return shared ? { ...stored, shared } : { ...stored, shared: null };
    }
    const found = this.found().find((one) => one.id === id);
    if (!found) throw new Error(`There is no dictation engine called ${id}`);
    return found;
  }

  private statusOfShared({ id, file }: Engine, { app, at, bytes }: Shared): EngineStatus {
    const { detector } = this.catalog;
    const toDownload = this.has(detector) ? 0 : detector.bytes;
    const state = this.jobs.get(id)?.state ?? (this.pathsOf(id) ? 'ready' : 'missing');
    return { id, state, bytes, totalBytes: bytes, error: this.failures.get(id) ?? null, files: [{ path: at, bytes }, ...(file ? this.storedAs(file) : [])], sharedBy: { app, toDownload } };
  }

  private refuse({ id, file }: Engine, app: string): void {
    this.refused.add(id);
    const next = file ? 'Download it here, or download it again there.' : `Try again, or download it again in ${app}.`;
    this.failures.set(id, { code: 'failed', message: `The model of ${app} did not load. ${next}`, needed: null, free: null });
    this.deps.onChange();
  }

  /** What there is of a file: all of it, or the part that came. */
  private readonly storedAs = (file: ModelFile): StoredFile[] => {
    const at = this.placeOf(file);
    return [at, partOf(at)].map((place) => ({ path: place, bytes: sizeOf(place) })).filter(({ bytes }) => bytes > 0);
  };

  private readonly placeOf = (file: ModelFile): string => path.join(this.deps.dir, storedName(file));

  private has(file: ModelFile): boolean {
    return sizeOf(this.placeOf(file)) === file.bytes;
  }

  private isWhole(engine: StoredEngine): boolean {
    return ownFilesOf(engine).every((file) => this.has(file));
  }

  private holdsSomeOf(engine: StoredEngine): boolean {
    return ownFilesOf(engine).some((file) => this.has(file) || sizeOf(partOf(this.placeOf(file))) > 0);
  }

  /** What this folder is to have for an engine: of another app's, the voice detector alone. */
  private neededBy(engine: Engine): ModelFile[] {
    return [this.catalog.detector, ...(engine.shared ? [] : ownFilesOf(engine))];
  }

  private async perform(engine: Engine, job: Job): Promise<void> {
    const { id, shared } = engine;
    try {
      let before = 0;
      for (const file of this.neededBy(engine)) {
        if (!this.has(file)) await this.fetchFile(file, job, before);
        before += file.bytes;
      }
      // Of a download that was begun before the other app had all of it.
      if (shared && engine.file) this.throwAwayParts(engine);
      this.removeOldVersions();
    } catch (err) {
      if (job.discard && engine.file) this.throwAwayParts(engine);
      else if (!job.controller.signal.aborted) this.failures.set(id, failureOf(err));
      throw err;
    } finally {
      if (this.jobs.get(id) === job) this.jobs.delete(id);
      this.deps.onChange();
    }
  }

  private fetchFile(file: ModelFile, job: Job, before: number): Promise<void> {
    let shown = '';
    const onProgress = (step: DownloadStep): void => {
      job.state = step.phase;
      job.bytes = before + step.bytes;
      const now = `${step.phase} ${Math.floor((step.bytes * 100) / file.bytes)}`;
      if (now === shown) return;
      shown = now;
      this.deps.onChange();
    };
    const request = { address: this.catalog.addressOf(file), target: this.placeOf(file), bytes: file.bytes, sha256: file.sha256, signal: job.controller.signal, onProgress };
    return download(request, this.deps);
  }

  /** What came of an engine: of one that is not all here, the files that are whole too. */
  private throwAwayParts(engine: StoredEngine): void {
    const isWhole = this.isWhole(engine);
    for (const at of ownFilesOf(engine).map(this.placeOf)) {
      fs.rmSync(partOf(at), { force: true });
      if (!isWhole) fs.rmSync(at, { force: true });
    }
    this.tidy();
  }

  /** What the engines share (the voice detector) goes when none of them is there, or on its way. */
  private tidy(): void {
    const { engines, detector } = this.catalog;
    if (this.jobs.size > 0 || engines.some((engine) => this.holdsSomeOf(engine)) || this.list().some(({ sharedBy }) => sharedBy)) return;
    for (const file of [detector, ...engines.flatMap(ownFilesOf)]) {
      fs.rmSync(this.placeOf(file), { force: true });
      fs.rmSync(partOf(this.placeOf(file)), { force: true });
    }
  }

  /** Files of a catalog before this one, whose engines have their new version now or are gone. */
  private removeOldVersions(): void {
    const known = new Set([this.catalog.detector, ...this.catalog.engines.flatMap(ownFilesOf)].flatMap((file) => [storedName(file), partOf(storedName(file))]));
    for (const name of fs.readdirSync(this.deps.dir)) {
      if (OWN_FILE.test(name) && !known.has(name)) fs.rmSync(path.join(this.deps.dir, name), { force: true });
    }
  }
}
