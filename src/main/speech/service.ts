// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation for the rest of the app: the engines to show, download and delete,
// and a microphone to open. Whoever has audio (a page, the phone) opens a
// microphone, feeds it and closes it, and never knows which engine is behind.
import path from 'node:path';
import { messageOf } from '../../common/unknown-values';
import { worker } from '../app-paths';
import { freeBytesOf } from '../disk-free';
import { ENGINES, engineFor, engineWithId } from './catalog';
import type { ModelLicense, SpeechEngine } from './catalog';
import type { DownloadDeps } from './download';
import { EngineProcess } from './engine-process';
import type { EngineChild, EngineFiles } from './engine-process';
import type { StreamEvent, StreamMode } from './engine-protocol';
import { openMicrophone, SpeechError } from './microphone';
import type { Microphone, MicrophoneEvent } from './microphone';
import { SpeechModels } from './models';
import type { EngineStatus } from './models';
import { vocabularyOf } from './vocabulary';

export interface SpeechDeps {
  /** The app's data folder: the models go in a folder of theirs under it. */
  dataDir: string;
  platform: string;
  arch: string;
  /** Electron's. */
  utilityProcess: { fork: (file: string, args: string[], options: { serviceName: string; stdio: 'ignore' }) => EngineChild };
  fetchImpl: DownloadDeps['fetchImpl'];
  /** The id of the engine the user chose, null for the one that is best on this computer. */
  chosenEngine: () => string | null;
  /** The language the user dictates in ('it'), null to let the engine find it. */
  language: () => string | null;
  projectNames: () => string[];
  /** The list of the engines changed: read `status` again. */
  onChange: () => void;
}

/** An engine as the settings show it. `isBest` is the one for this computer, `isUsed` the one a dictation takes now. */
export interface ShownEngine extends EngineStatus { name: string; license: ModelLicense; isBest: boolean; isUsed: boolean }

/** `unavailable` says why this computer has no dictation; the list is then empty. */
export interface SpeechStatus { unavailable: string | null; engines: ShownEngine[] }

/** Whether the engine of the next dictation is on this computer. 'unknown': which one it is could not be told, so far. */
export type EngineState = 'ready' | 'missing' | 'unknown';

/** What can be told with nothing started. `used` is the engine of the next dictation, null when the graphics card decides and was not looked for. */
export interface SpeechAtRest { engines: (EngineStatus & { name: string })[]; used: string | null }

export interface Speech {
  status: () => Promise<SpeechStatus>;
  /** Download an engine. It rejects with what stopped it, which `status` has too. */
  download: (id: string) => Promise<void>;
  cancelDownload: (id: string) => void;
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

  constructor(deps: SpeechDeps) {
    this.deps = deps;
    this.models = new SpeechModels({ dir: path.join(deps.dataDir, 'speech-models'), fetchImpl: deps.fetchImpl, freeBytes: freeBytesOf, stallMs: STALL_MS, onChange: deps.onChange });
    this.engine = new EngineProcess({
      // What it prints goes nowhere: a library may print what it hears.
      fork: () => deps.utilityProcess.fork(worker('speech-engine'), [], { serviceName: 'Axiboard Dictation', stdio: 'ignore' }),
      idleMs: IDLE_MS,
      onUnusable: (files) => { this.checkFiles(files); },
    });
  }

  async status(): Promise<SpeechStatus> {
    let gpu: boolean;
    try { gpu = await this.hasGpu(); } catch (err) { return { unavailable: messageOf(err), engines: [] }; }
    const best = engineFor({ chosen: null, gpu });
    const used = engineFor({ chosen: this.deps.chosenEngine(), gpu });
    return {
      unavailable: null,
      engines: ENGINES.map((engine) => ({ ...this.models.statusOf(engine.id), name: engine.name, license: engine.license, isBest: engine === best, isUsed: engine === used })),
    };
  }

  download(id: string): Promise<void> {
    return this.models.download(id);
  }

  cancelDownload(id: string): void {
    this.models.cancel(id);
  }

  async remove(id: string): Promise<void> {
    const files = this.models.pathsOf(id);
    if (files) await this.engine.stopUsing(files.engine);
    this.models.remove(id);
  }

  async engineState(): Promise<EngineState> {
    if (ENGINES.every(({ id }) => this.models.pathsOf(id) === null)) return 'missing';
    try {
      return this.models.pathsOf((await this.engineToUse()).id) ? 'ready' : 'missing';
    } catch {
      return 'unknown'; // The list of the engines says why.
    }
  }

  atRest(): SpeechAtRest {
    const chosen = this.deps.chosenEngine();
    // The chip of a Mac always has a graphics processor the engines can use.
    const isKnown = this.deps.platform === 'darwin' || (chosen !== null && engineWithId(chosen) !== null);
    return {
      engines: ENGINES.map(({ id, name }) => ({ ...this.models.statusOf(id), name })),
      used: isKnown ? engineFor({ chosen, gpu: true }).id : null,
    };
  }

  async isReady(): Promise<boolean> {
    return (await this.engineState()) === 'ready';
  }

  async warmUp(): Promise<void> {
    try {
      const files = this.models.pathsOf((await this.engineToUse()).id);
      if (files) this.engine.warmUp(files);
    } catch { /* the first dictation says what is wrong */ }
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
    const files = this.models.pathsOf(engine.id);
    if (!files) throw new SpeechError('no-model', `${engine.name} is not on this computer: download it first`);
    const language = engine.languageCode(this.deps.language());
    return this.engine.open(files, { mode, vocabulary: vocabularyOf(this.deps.projectNames()), ...(language ? { language } : {}) }, hear);
  }

  /** The engine of the next dictation. The graphics card is only looked for when it matters. */
  private async engineToUse(): Promise<SpeechEngine> {
    const chosen = this.deps.chosenEngine();
    const isKnown = chosen !== null && engineWithId(chosen) !== null;
    if (isKnown) this.checkAvailable();
    return engineFor({ chosen, gpu: isKnown ? false : await this.hasGpu() });
  }

  private checkAvailable(): void {
    const { platform, arch } = this.deps;
    if (platform === 'win32' && arch === 'arm64') throw new SpeechError('unavailable', 'There is no dictation engine for Windows on Arm');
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

  /** An engine did not load: a file that went bad on the disk is found and deleted, and the list asks for it again. */
  private checkFiles(files: EngineFiles): void {
    const engine = ENGINES.find((one) => this.models.pathsOf(one.id)?.engine === files.engine);
    if (engine) this.models.isIntact(engine.id).catch((err: unknown) => { console.warn(`[speech] could not check the engine: ${messageOf(err)}`); });
  }
}

export function createSpeech(deps: SpeechDeps): Speech {
  return new SpeechService(deps);
}
