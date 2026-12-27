// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program that writes what is said with a Core ML model, on a Mac
// (mac/speech), seen from the process of the engine. It is given the folder of
// the model and nothing else, stays while the model is loaded, and is started
// again after it fell. A piece of audio goes in as how many samples it has, in
// four bytes, and the samples; a line of JSON comes back for each, in order.
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fieldsOf } from '../../common/unknown-values';

/** The most the models take at a time: fifteen seconds, in samples. The same is in mac/speech/source/Parakeet.swift. */
export const MOST_SAMPLES = 240_000;

/** What this uses of the process. */
export interface ProgramChild {
  stdin: Pick<Writable, 'write' | 'on'>;
  stdout: Pick<Readable, 'setEncoding' | 'on'>;
  on: (event: 'exit' | 'error', listener: () => void) => unknown;
}

interface Waiting {
  answer: (text: string) => void;
  fail: (err: Error) => void;
}
interface Running {
  child: ProgramChild;
  waiting: Waiting[];
  ready: Promise<string>;
}

const PROGRAM = 'axiboard-speech';
const PASSED = ['HOME', 'USER', 'LOGNAME', 'TMPDIR'];
/** macOS 14, by the number of its kernel: the first with what the models use. */
const OLDEST_KERNEL = 23;

/** Starts it with nothing of the app's environment, which may hold keys. */
export function startProgram(program: string, folder: string, env: NodeJS.ProcessEnv = process.env): ProgramChild {
  return spawn(program, [folder], { stdio: ['pipe', 'pipe', 'ignore'], env: Object.fromEntries(PASSED.map((name) => [name, env[name]])) });
}

interface Host {
  platform: string;
  release: string;
  resourcesPath: string | undefined;
  exists: (file: string) => boolean;
}

/** The program in the packed app that runs, or null where there is none: only a build for a Mac has it. */
export function coreMlProgram({ platform, release, resourcesPath, exists }: Host): string | null {
  if (platform !== 'darwin' || !resourcesPath || Number.parseInt(release, 10) < OLDEST_KERNEL) return null;
  const program = path.join(resourcesPath, 'bin', PROGRAM);
  return exists(program) ? program : null;
}

/** Where macOS keeps the models as it made them ready for the program, for the next time: a cache, under the program's name. */
export const preparedModelsOf = (home: string): string => path.join(home, 'Library/Caches', PROGRAM);

/** One answer, to whoever has waited longest. */
function hear(line: string, waiting: Waiting[]): void {
  const next = waiting.shift();
  try {
    const { error, text } = fieldsOf(JSON.parse(line));
    if (typeof error === 'string') next?.fail(new Error(error));
    else next?.answer(typeof text === 'string' ? text : '');
  } catch {
    next?.fail(new Error('The dictation engine said something that cannot be read'));
  }
}

export class CoreMlModel {
  private readonly start: () => ProgramChild;
  private running: Running | null = null;

  constructor(start: () => ProgramChild) {
    this.start = start;
  }

  /** Over once the model is loaded. macOS gets a model ready the first time it is used, which takes up to a minute. */
  async load(): Promise<void> {
    await this.now().ready;
  }

  async transcribe(samples: Float32Array): Promise<string> {
    const running = this.now();
    await running.ready;
    const length = Buffer.alloc(4);
    length.writeUInt32LE(samples.length);
    const text = this.wait(running.waiting);
    running.child.stdin.write(Buffer.concat([length, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]));
    return text;
  }

  private now(): Running {
    this.running ??= this.begin();
    return this.running;
  }

  private begin(): Running {
    const child = this.start();
    const waiting: Waiting[] = [];
    const running: Running = { child, waiting, ready: this.wait(waiting) };
    const gone = (): void => {
      if (this.running === running) this.running = null;
      for (const { fail } of waiting.splice(0)) fail(new Error('The dictation engine stopped'));
    };
    let rest = '';
    child.stdout.setEncoding('utf8').on('data', (piece: string) => {
      rest += piece;
      for (let end = rest.indexOf('\n'); end !== -1; end = rest.indexOf('\n')) {
        hear(rest.slice(0, end), waiting);
        rest = rest.slice(end + 1);
      }
    });
    child.stdin.on('error', gone);
    child.on('error', gone);
    child.on('exit', gone);
    return running;
  }

  private wait(waiting: Waiting[]): Promise<string> {
    return new Promise((answer, fail) => {
      waiting.push({ answer, fail });
    });
  }
}
