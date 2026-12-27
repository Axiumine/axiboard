// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The model the user chose, as the voice asks it: each request with its limits,
// its time and how long it stays in memory. It takes seconds to read the long
// beginning of a command: warm() has it read when the voice is opened, and never
// when the app starts. Where the memory is short the model is let go of sooner,
// and the user is told. The engine keeps every conversation, with its pictures,
// for as long as the model is loaded: what it saw of the screen goes with it.
import type { Tool } from '../tool-schema';
import { BATCH, type ChatAnswer, type ChatMessage, type ChatRequest } from './chat';
import type { Ollama } from './ollama';
import { ModelProblem } from './problem';

export interface LocalModelDeps {
  ollama: Pick<Ollama, 'chat' | 'running' | 'unload'>;
  /** The name of the model in Settings; '' for none. */
  chosen: () => string;
  /** What a program could still take of the memory. */
  freeMb: () => number;
  now: () => number;
  log: { error(...args: unknown[]): void };
}

/** What every command begins with, to the letter: the words for the model, and its tools. */
export interface Beginning {
  system: string;
  tools: readonly Tool[];
}
export interface Question {
  system: string;
  user: string;
  /** PNG or JPEG in base64, for a model that sees. */
  images?: string[];
  /** A JSON schema the whole answer follows. */
  format?: object;
  maxTokens?: number;
}
export interface Step {
  messages: readonly ChatMessage[];
  tools: readonly Tool[];
}

const KEPT = '10m';
const KEPT_MS = 10 * 60_000;
const KEPT_WHEN_SHORT = '1m';
/** A command is short, and so is what is said of it. */
const STEP_TOKENS = 700;
const ANSWER_TOKENS = 3000;
/** The first request may have to load the model and read everything. */
const STEP_MS = 60_000;
const ANSWER_MS = 180_000;
/** In use, a model takes what it does on the disk and half as much again. */
const IN_USE = 1.5;
const SHORT = 'Little memory is free, so the model leaves it a minute after each command. The first command after that takes longer.';

/**
 * What is said to make the model ready, after the beginning. This kind of model goes back only to the points at which
 * the engine kept its state, and it keeps one a batch before the end of what it reads. With nearly a batch of words said,
 * that point is where the words of the user begin, and of each command only what is new is read. With a short word it is
 * a thousand tokens before, and those are read again each time. The few that are missing are for how a turn ends.
 */
const FILLER = `x${' x'.repeat(BATCH - 25)}`;

export class LocalModel {
  readonly #deps: LocalModelDeps;
  /** The model that was asked last. */
  #inUse = '';
  /** The beginning that was read, for the model it was read by. */
  #warmed = '';
  #warming: Promise<void> | null = null;
  /** When it was last asked: Ollama lets go of it some time after. */
  #askedAt = 0;
  /** How many times in a row everything was read again. */
  #readAgain = 0;
  #isShort = false;
  /** Whether it was shown a picture since it was loaded. */
  #hasSeen = false;
  /** The last time it was let go of for what it saw. */
  #forgetting: Promise<void> | null = null;

  constructor(deps: LocalModelDeps) {
    this.#deps = deps;
  }

  /** Whether there is a model to ask: with none, only the commands that need none are done. */
  isChosen(): boolean {
    return this.#deps.chosen() !== '';
  }

  /** What the user should know of the memory; '' when there is nothing. */
  note(): string {
    return this.#isShort ? SHORT : '';
  }

  /** One question with no tools, and its answer. Whatever goes wrong is a ModelProblem, with a sentence for the user. */
  async answer({ system, user, images, format, maxTokens = ANSWER_TOKENS }: Question, signal: AbortSignal): Promise<string> {
    const messages: ChatMessage[] = [
      { role: 'system', content: system },
      { role: 'user', content: user, ...(images && { images }) },
    ];
    const { text, isCut } = await this.#ask({ messages, maxTokens, ...(format && { format }) }, signal, ANSWER_MS);
    if (isCut) throw new ModelProblem('too-long', 'The answer was cut');
    return text;
  }

  /** One step of a command: what the model says, or the tools it wants. A call that cannot be read is asked for once more. */
  async step({ messages, tools }: Step, signal: AbortSignal): Promise<ChatAnswer> {
    await this.#warming;
    const request = { messages, tools, maxTokens: STEP_TOKENS };
    const answer = await this.#ask(request, signal, STEP_MS).catch((err: unknown) => {
      if (err instanceof ModelProblem && err.code === 'bad-call') return this.#ask({ ...request, isSecondTry: true }, signal, STEP_MS);
      throw err;
    });
    this.#noteReading(answer);
    return answer;
  }

  /** Has the beginning of every command read, so that the first one is quick. Never throws: the command itself says what is wrong. */
  warm(beginning: Beginning): Promise<void> {
    const key = JSON.stringify([this.#deps.chosen(), beginning]);
    const isReady = this.#warmed === key && this.#deps.now() - this.#askedAt < KEPT_MS;
    if (this.#warming || isReady || !this.isChosen()) return this.#warming ?? Promise.resolve();
    this.#warming = this.#read(beginning).then((isRead) => {
      this.#warmed = isRead ? key : '';
      this.#warming = null;
    });
    return this.#warming;
  }

  /** What it saw of the screen leaves the memory, and the model with it: nothing less does. Without a picture it stays, for the next command. Null when it never saw one; never rejects. */
  forgetPictures(): Promise<void> | null {
    if (this.#hasSeen)
      this.#forgetting = this.#letGo().catch((err: unknown) => {
        this.#deps.log.error('[voice] the model could not be let go of:', err);
      });
    return this.#forgetting;
  }

  /** Another was chosen: the memory of the one before is given back, as there may be no room for both. */
  async #letGoOfOther(chosen: string): Promise<void> {
    if (this.#inUse !== '' && this.#inUse !== chosen) await this.#letGo();
    this.#inUse = chosen;
  }

  async #letGo(): Promise<void> {
    const before = this.#inUse;
    this.#inUse = '';
    this.#warmed = '';
    this.#readAgain = 0;
    this.#hasSeen = false;
    await this.#deps.ollama.unload(before);
  }

  async #read({ system, tools }: Beginning): Promise<boolean> {
    try {
      await this.#lookAtMemory();
      // Loaded only to be let go of again, it would take the memory for nothing.
      if (this.#isShort) return false;
      await this.#ask(
        {
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: FILLER },
          ],
          tools,
          maxTokens: 1,
        },
        new AbortController().signal,
        STEP_MS,
      );
      return true;
    } catch (err) {
      if (!(err instanceof ModelProblem)) this.#deps.log.error('[voice] the model could not be made ready:', err);
      return false;
    }
  }

  async #lookAtMemory(): Promise<void> {
    const { chosen, freeMb, ollama } = this.#deps;
    const bytes = (await ollama.running())?.models.find(({ name }) => name === chosen())?.bytes ?? 0;
    this.#isShort = freeMb() * 1e6 < bytes * IN_USE;
  }

  /** Ollama drops what it had read when the memory is short: once may happen, twice in a row says that it is. */
  #noteReading({ isReadAgain }: ChatAnswer): void {
    if (!this.#warmed) return;
    this.#readAgain = isReadAgain ? this.#readAgain + 1 : 0;
    if (this.#readAgain > 1) this.#isShort = true;
  }

  async #ask(request: Omit<ChatRequest, 'model' | 'keepAlive'>, signal: AbortSignal, withinMs: number): Promise<ChatAnswer> {
    const model = this.#deps.chosen();
    if (!model) throw new ModelProblem('missing', 'No model is chosen');
    await this.#letGoOfOther(model);
    this.#hasSeen ||= request.messages.some((message) => 'images' in message);
    this.#askedAt = this.#deps.now();
    const inTime = AbortSignal.timeout(withinMs);
    try {
      return await this.#deps.ollama.chat({ ...request, model, keepAlive: this.#isShort ? KEPT_WHEN_SHORT : KEPT }, { signal: AbortSignal.any([signal, inTime]) });
    } catch (err) {
      if (inTime.aborted && !signal.aborted) throw new ModelProblem('too-slow', 'The model did not answer in time', err);
      throw err;
    }
  }
}
