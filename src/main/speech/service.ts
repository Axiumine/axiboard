// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation for the rest of the app: the engines to show, download and delete,
// and a microphone to open. Whoever has audio (a page, the phone) opens a
// microphone, feeds it and closes it, and never knows which engine is behind.
import path from 'node:path';
import type { EngineToDownload } from '../../common/ipc/listening-api';
import type { StoredFile } from '../../common/stored-file';
import { messageOf } from '../../common/unknown-values';
import { worker } from '../app-paths';
import { freeBytesOf } from '../disk-free';
import { ENGINES, bestEngine, settledEngine, suggestedEngine } from './catalog';
import type { KnownEngine, ModelLicense, SpeechEngine } from './catalog';
import type { DownloadDeps } from './download';
import { EngineProcess } from './engine-process';
import type { EngineChild, EngineFiles } from './engine-process';
import type { StreamEvent, StreamMode } from './engine-protocol';
import { openMicrophone, SpeechError } from './microphone';
import type { Microphone, MicrophoneEvent } from './microphone';
import { SpeechModels } from './models';
import type { EngineStatus } from './models';
import { bytesIn, foundEngines } from './other-apps';
import type { FoundEngine, OtherApp } from './other-apps';
import { vocabularyOf } from './vocabulary';

export interface SpeechDeps {
  /** The app's data folder: the models go in a folder of theirs under it. */
  dataDir: string;
  /** The other apps of this computer that keep speech models, to use theirs where they are. */
  otherApps?: readonly OtherApp[];
  /** What runs a Core ML model, or null where there is no such program. */
  coreMlProgram?: string | null;
  /** Where macOS keeps what it made ready for that program. */
  preparedModels?: string;
  /** What runs TinyASR, or null where there is none: it is then not among the engines. */
  tinyAsrProgram?: string | null;
  platform: string;
  arch: string;
  /** Electron's. */
  utilityProcess: { fork: (file: string, args: string[], options: { serviceName: string; stdio: 'ignore' }) => EngineChild };
  fetchImpl: DownloadDeps['fetchImpl'];
  /** The id of the engine the user chose, null for the one that is best on this computer. */
  chosenEngine: () => string | null;
  /** The language the user dictates in ('it'), null to let the engine find it. */
  language: () => string | null;
  /** The language of the computer ('it'), for an engine that is not sure of what it hears; empty when it is not known. */
  systemLanguage: () => string;
  projectNames: () => string[];
  /** The list of the engines changed: read `status` again. */
  onChange: () => void;
}

/** An engine as the settings show it. `isBest` is the one for this computer, `isSuggested` the one for who chose none, `isUsed` the one a dictation takes now. `note`: what else to know before it is used. */
export interface ShownEngine extends EngineStatus {
  name: string;
  license: ModelLicense;
  isBest: boolean;
  isSuggested: boolean;
  isUsed: boolean;
  note?: string;
}

/** `unavailable` says why this computer has no dictation; the list is then empty. `detector`: the voice detector every engine needs, once it is here. `prepared`: what macOS made ready of the Core ML models that were used. */
export interface SpeechStatus {
  unavailable: string | null;
  engines: ShownEngine[];
  detector: StoredFile | null;
  prepared: StoredFile | null;
}

/** Whether the engine of the next dictation is on this computer. 'unknown': which one it is could not be told, so far. */
export type EngineState = 'ready' | 'missing' | 'unknown';

/** What can be told with nothing started. `used` is the engine of the next dictation, null when the graphics card decides and was not looked for. `first`: the one the first dictation downloads, as the user chose none. */
export interface SpeechAtRest {
  engines: (EngineStatus & { name: string })[];
  used: string | null;
  first: EngineToDownload | null;
}

export interface Speech {
  status: () => Promise<SpeechStatus>;
  /** Download an engine, or what is missing to use another app's. It rejects with what stopped it, which `status` has too. */
  download: (id: string) => Promise<void>;
  cancelDownload: (id: string) => void;
  /** It rejects for a model that another app keeps. */
  remove: (id: string) => Promise<void>;
  /** Nothing is started to say 'missing' when none is downloaded. */
  engineState: () => Promise<EngineState>;
  /** For who only looks: no process is started for it. */
  atRest: () => SpeechAtRest;
  /** Whether a dictation opened now would have its engine. */
  isReady: () => Promise<boolean>;
  /** Load the engine before the first word: to be called when the user turns the voice on. */
  warmUp: () => Promise<void>;
  open: (request: { mode: StreamMode; onEvent: (event: MicrophoneEvent) => void }) => Microphone;
  /** The app is closing. */
  dispose: () => void;
}

const IDLE_MS = 5 * 60_000;
const STALL_MS = 60_000;
/** The library is made with Microsoft's compiler, whose run-time files neither it nor Electron carries. */
const WINDOWS_NEEDS = 'If it is missing, install the Microsoft Visual C++ Redistributable: https://aka.ms/vs/17/release/vc_redist.x64.exe';

class SpeechService implements Speech {
  private readonly deps: SpeechDeps;
  private readonly models: SpeechModels;
  private readonly engine: EngineProcess;
  /** The engines of the catalog that this app can run. */
  private readonly catalog: readonly SpeechEngine[];
  /** Other apps' models are of use only where they can be run. */
  private readonly otherApps: readonly OtherApp[];

  constructor(deps: SpeechDeps) {
    this.deps = deps;
    this.catalog = ENGINES.filter(({ tinyAsr }) => !tinyAsr || deps.tinyAsrProgram);
    const isRun = Boolean(deps.coreMlProgram);
    this.otherApps = (deps.otherApps ?? []).map((app) => ({ ...app, coreMl: isRun ? app.coreMl : null }));
    this.models = new SpeechModels({ otherApps: this.otherApps, dir: path.join(deps.dataDir, 'speech-models'), fetchImpl: deps.fetchImpl, freeBytes: freeBytesOf, stallMs: STALL_MS, onChange: deps.onChange });
    this.engine = new EngineProcess({
      // What it prints goes nowhere: a library may print what it hears.
      fork: () => deps.utilityProcess.fork(worker('speech-engine'), [], { serviceName: 'Axiboard Dictation', stdio: 'ignore' }),
      idleMs: IDLE_MS,
      onUnusable: (files) => {
        this.checkFiles(files);
      },
    });
  }

  async status(): Promise<SpeechStatus> {
    let gpu: boolean;
    try {
      gpu = await this.hasGpu();
    } catch (err) {
      return { unavailable: messageOf(err), engines: [], detector: null, prepared: null };
    }
    const best = bestEngine(gpu);
    const all = this.engines();
    const suggested = suggestedEngine(this.languageOf(), all);
    const used = this.settled(all) ?? bestEngine(gpu, all);
    return {
      unavailable: null,
      engines: all.map((engine) => ({
        ...this.models.statusOf(engine.id),
        name: engine.name,
        license: engine.license,
        isBest: engine === best,
        isSuggested: engine === suggested,
        isUsed: engine === used,
        ...(engine.note !== undefined && { note: engine.note }),
      })),
      detector: this.models.detector(),
      prepared: this.prepared(),
    };
  }

  download(id: string): Promise<void> {
    return this.models.download(id);
  }

  cancelDownload(id: string): void {
    this.models.cancel(id);
  }

  async remove(id: string): Promise<void> {
    const files = this.models.statusOf(id).sharedBy ? null : this.models.pathsOf(id);
    if (files) await this.engine.stopUsing(files.engine);
    this.models.remove(id);
  }

  async engineState(): Promise<EngineState> {
    if (this.engines().every(({ id }) => this.models.pathsOf(id) === null)) return 'missing';
    try {
      return this.models.pathsOf((await this.engineToUse()).id) ? 'ready' : 'missing';
    } catch {
      return 'unknown'; // The list of the engines says why.
    }
  }

  atRest(): SpeechAtRest {
    const engines = this.engines();
    // The chip of a Mac always has a graphics processor the engines can use.
    const used = this.settled(engines) ?? (this.deps.platform === 'darwin' ? bestEngine(true, engines) : null);
    return {
      engines: engines.map(({ id, name }) => ({ ...this.models.statusOf(id), name })),
      used: used?.id ?? null,
      first: this.first(engines),
    };
  }

  async isReady(): Promise<boolean> {
    return (await this.engineState()) === 'ready';
  }

  async warmUp(): Promise<void> {
    try {
      const files = this.filesOf(await this.engineToUse());
      if (files) this.engine.warmUp(files);
    } catch {
      /* the first dictation says what is wrong */
    }
  }

  open({ mode, onEvent }: { mode: StreamMode; onEvent: (event: MicrophoneEvent) => void }): Microphone {
    return openMicrophone(this.engine, (hear) => this.start(mode, hear), onEvent);
  }

  dispose(): void {
    this.models.close();
    void this.engine.stop();
  }

  private async start(mode: StreamMode, hear: (event: StreamEvent) => void): Promise<number> {
    const engine = await this.engineToUse();
    const files = this.filesOf(engine);
    if (!files) throw new SpeechError('no-model', `${engine.name} is not on this computer: download it first`);
    const asked = this.deps.language();
    if (asked !== null && engine.languages?.includes(asked) === false) throw new SpeechError('other-language', `${engine.name} does not write the language chosen in Settings › Voice: choose another language there, or another engine`);
    const language = engine.languageCode(asked);
    return this.engine.open(files, { mode, vocabulary: vocabularyOf(this.deps.projectNames()), ...(language ? { language } : {}) }, hear);
  }

  /** The engine of the next dictation. The graphics card is only looked for when it matters. */
  private async engineToUse(): Promise<KnownEngine> {
    const engines = this.engines();
    const settled = this.settled(engines);
    if (!settled) return bestEngine(await this.hasGpu(), engines);
    this.checkAvailable();
    return settled;
  }

  /** The language that is dictated, as far as it is known: the one of the settings, else the computer's. */
  private languageOf(): string {
    return this.deps.language() ?? this.deps.systemLanguage();
  }

  private settled(engines: readonly KnownEngine[]): KnownEngine | undefined {
    return settledEngine({ chosen: this.deps.chosenEngine(), language: this.languageOf() }, engines);
  }

  /** The engine the first dictation downloads: none for who chose one, or has it already. */
  private first(engines: readonly KnownEngine[]): EngineToDownload | null {
    const chosen = this.deps.chosenEngine();
    const isSettled = !this.isMade || engines.some(({ id }) => id === chosen);
    const suggested = isSettled ? undefined : suggestedEngine(this.languageOf(), engines);
    if (!suggested || this.models.pathsOf(suggested.id)) return null;
    return { id: suggested.id, name: suggested.name, bytes: this.models.statusOf(suggested.id).totalBytes };
  }

  private readonly found = (): FoundEngine[] => foundEngines(this.otherApps);

  private prepared(): StoredFile | null {
    const at = this.deps.preparedModels;
    const bytes = at === undefined ? 0 : bytesIn(at);
    return at !== undefined && bytes > 0 ? { path: at, bytes } : null;
  }

  /** Those of the catalog, and those that another app has now. */
  private engines(): KnownEngine[] {
    return [...this.catalog, ...this.found()];
  }

  private filesOf({ id, languages }: KnownEngine): EngineFiles | null {
    const paths = this.models.pathsOf(id);
    if (!paths) return null;
    const { tinyAsr, ...files } = paths;
    const { coreMlProgram, tinyAsrProgram: program, systemLanguage } = this.deps;
    const isCoreMl = !ENGINES.some((engine) => engine.id === id);
    if (isCoreMl && coreMlProgram) return { ...files, program: coreMlProgram };
    if (!tinyAsr || !program) return files;
    const usual = systemLanguage();
    return { ...files, tinyAsr: { ...tinyAsr, program, ...(languages?.includes(usual) && { usual }) } };
  }

  /** Whether an engine is made for this kind of computer. */
  private get isMade(): boolean {
    return this.deps.platform !== 'win32' || this.deps.arch !== 'arm64';
  }

  private checkAvailable(): void {
    if (!this.isMade) throw new SpeechError('unavailable', 'There is no dictation engine for Windows on Arm');
  }

  private async hasGpu(): Promise<boolean> {
    this.checkAvailable();
    try {
      return await this.engine.hasGpu();
    } catch (err) {
      const why = `The dictation engine does not start on this computer: ${messageOf(err)}`;
      throw new SpeechError('unavailable', this.deps.platform === 'win32' ? `${why}. ${WINDOWS_NEEDS}` : why);
    }
  }

  /** An engine did not load: a file that went bad on the disk is found and deleted, and the list asks for it again. Another app's is left as it is. */
  private checkFiles(files: EngineFiles): void {
    const engine = this.engines().find((one) => this.models.pathsOf(one.id)?.engine === files.engine);
    if (engine)
      this.models.isIntact(engine.id).catch((err: unknown) => {
        console.warn(`[speech] could not check the engine: ${messageOf(err)}`);
      });
  }
}

export function createSpeech(deps: SpeechDeps): Speech {
  return new SpeechService(deps);
}
