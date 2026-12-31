// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process of the speech engine, seen from the app. It is started by the
// first dictation, keeps the models loaded for the next ones and is closed after
// a while without work, unless the app is always listening. When it falls (a
// native library can) the app goes on: whoever was dictating is told, and the
// next dictation starts another.
import { isFromEngine } from './engine-protocol';
import type { FromEngine, StreamEvent, StreamMode, ToEngine } from './engine-protocol';
import type { TinyAsrFiles } from './tinyasr';

/** `program`: what runs a Core ML model, whose folder is then `engine`. `tinyAsr`: what a model of TinyASR needs beside it. */
export interface EngineFiles {
  engine: string;
  detector: string;
  program?: string;
  tinyAsr?: TinyAsrFiles;
}

export interface StreamOptions {
  mode: StreamMode;
  language?: string;
  vocabulary: string[];
}

/** What this uses of Electron's UtilityProcess. */
export interface EngineChild {
  postMessage: (message: ToEngine) => void;
  on: {
    (event: 'message', listener: (message: unknown) => void): unknown;
    (event: 'exit', listener: () => void): unknown;
  };
  kill: () => boolean;
}

interface EngineProcessDeps {
  fork: () => EngineChild;
  idleMs: number;
  /** These files did not load: they may be damaged. */
  onUnusable: (files: EngineFiles) => void;
}

interface Stream {
  mode: StreamMode;
  onEvent: (event: StreamEvent) => void;
}

interface Probe {
  answer: (gpu: boolean) => void;
  fail: (err: Error) => void;
}

interface Running {
  child: EngineChild;
  files: EngineFiles | null;
  loaded: boolean;
  streams: Map<number, Stream>;
  probe: Probe | null;
  gone: Promise<void>;
}

const STOPPED = 'The dictation engine stopped';
const CHANGED = 'The dictation engine was changed';

const isSame = (a: EngineFiles, b: EngineFiles): boolean => a.engine === b.engine && a.detector === b.detector;

export class EngineProcess {
  private readonly deps: EngineProcessDeps;
  private running: Running | null = null;
  private gpu: Promise<boolean> | null = null;
  private lastStream = 0;
  private idle: NodeJS.Timeout | undefined;

  constructor(deps: EngineProcessDeps) {
    this.deps = deps;
  }

  /** Whether this computer has a graphics card the engines can use; it does not change while the app is open. */
  hasGpu(): Promise<boolean> {
    this.gpu ??= this.askForGpu().catch((err: unknown) => {
      this.gpu = null;
      throw err;
    });
    return this.gpu;
  }

  /** Load the models before they are needed: the first time in Electron takes seconds. */
  warmUp(files: EngineFiles): void {
    this.running = this.withFiles(files);
    this.worked();
  }

  /** Open a microphone. What it is sent from now on is heard, also while the models load. */
  open(files: EngineFiles, options: StreamOptions, onEvent: (event: StreamEvent) => void): number {
    const running = this.withFiles(files);
    this.running = running;
    this.lastStream += 1;
    const stream = this.lastStream;
    running.streams.set(stream, { mode: options.mode, onEvent });
    running.child.postMessage({ type: 'open', stream, ...options });
    this.worked();
    return stream;
  }

  audio(stream: number, samples: Float32Array): void {
    this.send({ type: 'audio', stream, samples });
  }

  /** No more audio: a `closed` event brings the whole text. */
  close(stream: number): void {
    this.send({ type: 'close', stream });
  }

  /** Forget a microphone: no event of it comes any more. */
  drop(stream: number): void {
    this.send({ type: 'drop', stream });
    this.running?.streams.delete(stream);
    this.worked();
  }

  /** Close the process, and wait until it holds no file. */
  async stop(): Promise<void> {
    const { running } = this;
    if (!running) return;
    this.leave(running, STOPPED);
    await running.gone;
  }

  /** Close the process if it uses the engine in this file, which is about to be deleted. */
  async stopUsing(engine: string): Promise<void> {
    if (this.running?.files?.engine === engine) await this.stop();
  }

  private send(message: Extract<ToEngine, { stream: number }>): void {
    if (!this.running?.streams.has(message.stream)) return;
    this.running.child.postMessage(message);
    this.worked();
  }

  private askForGpu(): Promise<boolean> {
    const running = this.running ?? this.start();
    this.running = running;
    this.worked();
    return new Promise((answer, fail) => {
      running.probe = { answer, fail };
      running.child.postMessage({ type: 'probe' });
    });
  }

  private withFiles(files: EngineFiles): Running {
    if (this.running?.files && !isSame(this.running.files, files)) this.leave(this.running, CHANGED);
    const running = this.running ?? this.start();
    if (!running.files) {
      running.files = files;
      running.child.postMessage({ type: 'load', ...files });
    }
    return running;
  }

  private start(): Running {
    const child = this.deps.fork();
    const gone = new Promise<void>((resolve) => {
      child.on('exit', () => {
        resolve();
      });
    });
    const running: Running = { child, files: null, loaded: false, streams: new Map(), probe: null, gone };
    // One that was left says nothing more to anyone.
    child.on('message', (message) => {
      if (this.running === running && isFromEngine(message)) this.hear(running, message);
    });
    child.on('exit', () => {
      if (this.running !== running) return;
      this.running = null;
      this.failAll(running, STOPPED);
      if (running.files && !running.loaded) this.deps.onUnusable(running.files);
    });
    return running;
  }

  private hear(running: Running, message: FromEngine): void {
    switch (message.type) {
      case 'probed':
        running.probe?.answer(message.gpu);
        break;
      case 'loaded':
        running.loaded = true;
        break;
      case 'unusable':
        this.leave(running, message.message);
        if (running.files) this.deps.onUnusable(running.files);
        break;
      default:
        this.tell(running, message);
    }
  }

  private tell(running: Running, event: StreamEvent): void {
    const stream = running.streams.get(event.stream);
    if (event.type === 'closed' || event.type === 'failed') running.streams.delete(event.stream);
    this.worked();
    stream?.onEvent(event);
  }

  /** Close a process that is not wanted any more. */
  private leave(running: Running, why: string): void {
    if (this.running === running) this.running = null;
    clearTimeout(this.idle);
    this.failAll(running, why);
    running.child.kill();
  }

  private failAll(running: Running, message: string): void {
    const streams = [...running.streams];
    running.streams.clear();
    running.probe?.fail(new Error(message));
    for (const [stream, { onEvent }] of streams) onEvent({ type: 'failed', stream, message });
  }

  /** There was work: the wait before the process is closed begins again. */
  private worked(): void {
    clearTimeout(this.idle);
    const { running } = this;
    if (!running || [...running.streams.values()].some((stream) => stream.mode !== 'dictation')) return;
    this.idle = setTimeout(() => {
      this.leave(running, STOPPED);
    }, this.deps.idleMs);
  }
}
