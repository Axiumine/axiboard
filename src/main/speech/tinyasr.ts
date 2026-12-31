// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// TinyASR (github.com/dkaraush/tinyasr), a small recognizer in WebAssembly: the only module that speaks to it. Its
// functions are those of its C header, include/tinyasr.h and include/tinylid.h: what they are given is put in its
// memory first, and a number says where. It runs in the engine's own process, on one core.
//
// It is given a finished piece of speech, never a microphone: what it writes live grows in memory without end.
// It is told no words of the user's: in Italian they change nothing, and in English they add mistakes.
import fs from 'node:fs';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { narrowed } from '../../common/narrow';
import { fieldOf, fieldsOf, isList, isObject } from '../../common/unknown-values';
import type { TranscribeRequest } from './library';

/** What TinyASR needs beside its model. `usual`: the language to take when it is not sure of the one it hears. */
export interface TinyAsrFiles {
  program: string;
  voice: string;
  languages: string;
  usual?: string;
}

type Call = (...given: number[]) => number;
const CALLS = ['tinyasr_alloc', 'tinyasr_dealloc', 'tinyasr_load', 'tinyasr_lang_count', 'tinyasr_lang', 'tinyasr_file_new', 'tinyasr_file_push', 'tinyasr_file_finish', 'tinyasr_file_next', 'tinyasr_file_free', 'tinylid_load', 'tinylid_set_vad', 'tinylid_detect'] as const;
type Program = Readonly<Record<(typeof CALLS)[number], Call>> & { readonly memory: { readonly buffer: ArrayBuffer } };

/** A place in the memory of the program. */
interface Block {
  at: number;
  length: number;
}

const isProgram = (value: unknown): value is Program => isObject(value) && isObject(value.memory) && value.memory.buffer instanceof ArrayBuffer && CALLS.every((name) => typeof value[name] === 'function');

/** Compile and start a program, which asks for nothing but a clock. */
async function startProgram(bytes: Uint8Array): Promise<unknown> {
  const { instantiate } = narrowed(fieldOf(globalThis, 'WebAssembly'), (value): value is { instantiate: (code: Uint8Array, given: object) => Promise<unknown> } => typeof fieldsOf(value).instantiate === 'function', 'a system that runs WebAssembly');
  const started = await instantiate(bytes, { env: { now: () => performance.now() / 1000 } });
  return fieldOf(fieldOf(started, 'instance'), 'exports');
}

/** The program's memory, where what it is given is put and what it answers is read. */
class Memory {
  private readonly program: Program;

  constructor(program: Program) {
    this.program = program;
  }

  /** Looked at anew each time: when the memory grows, the one before is gone. */
  private bytes(): Uint8Array {
    return new Uint8Array(this.program.memory.buffer);
  }

  put(data: Uint8Array): Block {
    const block = { at: this.program.tinyasr_alloc(data.length), length: data.length };
    this.bytes().set(data, block.at);
    return block;
  }

  putText(text: string): Block {
    return this.put(Buffer.from(`${text}\0`));
  }

  /** Room for an answer. */
  room(length: number): Block {
    return this.put(new Uint8Array(length));
  }

  text(at: number): string {
    const bytes = this.bytes();
    return Buffer.from(bytes.subarray(at, bytes.indexOf(0, at))).toString();
  }

  number({ at }: Block): number {
    return new DataView(this.program.memory.buffer).getFloat32(at, true);
  }

  free(...blocks: Block[]): void {
    for (const { at, length } of blocks) this.program.tinyasr_dealloc(at, length);
  }
}

const MOST_ERROR = 512;
/** The longest name of a language, as tinylid.h says. */
const MOST_NAME = 32;
/** Its own choice (four): fewer or more ways at once make more mistakes. */
const USUAL_WIDTH = 0;
/** Under this it takes one language for another: nearly every mistake of its in Italian was. */
const SURE = 0.3;
/** Silence before and after what it hears, in samples: a fifth of a second. A word that begins at once is lost without it. */
const QUIET = 3200;

/** The words of an answer, one after the other; `join` is on one that has no space before it. */
function sentenceOf(answers: readonly string[]): string {
  const words = answers.flatMap((answer) => {
    const said: unknown = JSON.parse(answer);
    return isList(said) ? said.map(fieldsOf) : [];
  });
  return words
    .flatMap(({ text, join }) => (typeof text === 'string' ? [join === true ? text : ` ${text}`] : []))
    .join('')
    .trim();
}

const soon = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** One that is loaded. After a failure it is thrown away whole, so what it was given is given back only when all went well. */
class Recognizer {
  private readonly program: Program;
  private readonly memory: Memory;
  private readonly usual: string | undefined;
  private readonly models: number;
  private readonly finder: number;
  private readonly languages: string[];
  private lastSure: string | undefined;

  constructor(program: Program, files: Record<'model' | 'voice' | 'languages', Uint8Array>, usual: string | undefined) {
    this.program = program;
    this.memory = new Memory(program);
    this.usual = usual;
    const [model, voice, languages] = [this.memory.put(files.model), this.memory.put(files.voice), this.memory.put(files.languages)];
    this.models = this.orWhy((why, most) => program.tinyasr_load(model.at, model.length, voice.at, voice.length, why, most));
    this.finder = program.tinylid_load(languages.at, languages.length);
    if (!this.finder || program.tinylid_set_vad(this.finder, voice.at, voice.length) !== 0) throw new Error('The languages of TinyASR do not load');
    this.memory.free(model, voice, languages);
    this.languages = Array.from({ length: program.tinyasr_lang_count(this.models) }, (_, index) => this.memory.text(program.tinyasr_lang(this.models, index)));
  }

  async write(samples: Float32Array, { language, signal }: TranscribeRequest): Promise<string> {
    const heard = new Float32Array(samples.length + 2 * QUIET);
    heard.set(samples, QUIET);
    const audio = this.memory.put(new Uint8Array(heard.buffer));
    let text = '';
    for (const told of language === undefined ? this.likely(audio, heard.length) : [language]) {
      if (text === '' && !signal.aborted) text = await this.textIn(told, audio, heard.length, signal);
    }
    this.memory.free(audio);
    return text;
  }

  private async textIn(language: string, audio: Block, samples: number, signal: AbortSignal): Promise<string> {
    const { program, memory } = this;
    const told = memory.putText(language);
    const file = this.orWhy((why, most) => program.tinyasr_file_new(this.models, told.at, USUAL_WIDTH, why, most));
    program.tinyasr_file_push(file, audio.at, samples);
    program.tinyasr_file_finish(file);
    memory.free(told);
    const answers: string[] = [];
    let at: number;
    do {
      // It holds the process while it writes: between one part and the next, the microphone is heard.
      await soon();
      at = signal.aborted ? 0 : program.tinyasr_file_next(file);
      if (at) answers.push(memory.text(at));
    } while (at);
    program.tinyasr_file_free(file);
    return signal.aborted ? '' : sentenceOf(answers);
  }

  /**
   * The languages to try, among those it writes: the likeliest first. Told the wrong one it often writes nothing at all,
   * and then the one it had found, unsure as it was, is worth a try.
   */
  private likely(audio: Block, samples: number): string[] {
    const { memory } = this;
    const [among, name, sure] = [memory.putText(this.languages.join(',')), memory.room(MOST_NAME), memory.room(4)];
    const isFound = this.program.tinylid_detect(this.finder, audio.at, samples, among.at, name.at, name.length, sure.at) === 1;
    const found = isFound ? memory.text(name.at) : undefined;
    if (isFound && memory.number(sure) >= SURE) this.lastSure = found;
    memory.free(among, name, sure);
    const known = [this.lastSure ?? this.usual, found].filter((language) => language !== undefined);
    return known.length > 0 ? [...new Set(known)] : this.languages.slice(0, 1);
  }

  /** What `make` gives, or the reason it writes for giving none. */
  private orWhy(make: (why: number, most: number) => number): number {
    const why = this.memory.room(MOST_ERROR);
    const made = make(why.at, why.length);
    if (!made) throw new Error(this.memory.text(why.at));
    this.memory.free(why);
    return made;
  }
}

const unpacked = async (file: string): Promise<Uint8Array> => promisify(gunzip)(await fs.promises.readFile(file));

/** Open TinyASR with a model of its own. `start` is replaced in tests. */
export async function openTinyAsr({ program, model, voice, languages, usual }: TinyAsrFiles & { model: string }, start = startProgram): Promise<{ transcribe: (samples: Float32Array, request: TranscribeRequest) => Promise<string> }> {
  const open = async (): Promise<Recognizer> => {
    const [code, ...parts] = await Promise.all([fs.promises.readFile(program), unpacked(model), unpacked(voice), unpacked(languages)]);
    return new Recognizer(narrowed(await start(code), isProgram, 'the TinyASR this app is made for'), { model: parts[0], voice: parts[1], languages: parts[2] }, usual);
  };
  let opened: Recognizer | null = await open();
  return {
    transcribe: async (samples, request) => {
      const recognizer = (opened ??= await open());
      try {
        return await recognizer.write(samples, request);
      } catch (err) {
        // A program that stopped halfway cannot go on: the next piece has another.
        opened = null;
        throw err;
      }
    },
  };
}
