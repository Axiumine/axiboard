// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Commands: what Ollama has, a download of a model that is
// offered, and a try of the one that is chosen, in which nothing is done.

import fs from 'node:fs';
import type { LocalModelState, ModelDownload, ModelTry, ShownModel } from '../../common/ipc/local-model-api';
import type { StoredFile } from '../../common/stored-file';
import { messageOf } from '../../common/unknown-values';
import { isOffered, OFFERED } from './catalog';
import type { ChatAnswer } from './chat';
import { isSameModel } from './names';
import type { InstalledModel, Ollama, Running } from './ollama';
import { ModelProblem } from './problem';

export interface ModelSetupDeps {
  ollama: Pick<Ollama, 'running' | 'abilitiesOf' | 'filesOf' | 'download'>;
  chosen: () => string;
  /** What the voice's model makes of a command: the tools it would call. */
  understand: (said: string) => Promise<ChatAnswer>;
  changed: (state: LocalModelState) => void;
  now: () => number;
  log: { error(...args: unknown[]): void };
}

/** The command of the try, and the tool it is for. */
const SAID = 'Open the settings';
const TOOL = 'run_app_command';
/** A download says where it is many times a second. */
const EVERY_MS = 250;

type Kept = InstalledModel & { files: StoredFile[] };

/** Those that can be seen: Ollama may run as another user, whose folder is closed. */
function seen(files: readonly string[]): StoredFile[] {
  return files.flatMap((path) => {
    const stat = fs.statSync(path, { throwIfNoEntry: false });
    return stat ? [{ path, bytes: stat.size }] : [];
  });
}

/** Those that are offered first, then what else is on the computer. */
function shown(installed: readonly Kept[]): ShownModel[] {
  const has = (name: string): Kept | undefined => installed.find((model) => isSameModel(model.name, name));
  const offered = OFFERED.map(({ name, gigabytes, about }) => ({ name, about, bytes: has(name)?.bytes ?? gigabytes * 1e9, isInstalled: has(name) !== undefined, files: has(name)?.files ?? [] }));
  const others = installed.filter(({ name }) => !OFFERED.some((model) => isSameModel(name, model.name)));
  return [...offered, ...others.map(({ name, bytes, files }) => ({ name, bytes, about: '', isInstalled: true, files }))];
}

export class ModelSetup {
  readonly #deps: ModelSetupDeps;
  #download: (ModelDownload & { stop: AbortController }) | null = null;
  /** Why the last download did not end. */
  #failed: string | null = null;
  /** What was told last: a download goes on from it, without asking Ollama for all of it again. */
  #told: LocalModelState | null = null;
  #toldAt = 0;

  constructor(deps: ModelSetupDeps) {
    this.#deps = deps;
  }

  async state(): Promise<LocalModelState> {
    const chosen = this.#deps.chosen();
    let running: Running | null = null;
    let problem: string | null = null;
    try {
      running = await this.#deps.ollama.running();
      if (running && chosen && !this.#download) await this.#check(chosen);
    } catch (err) {
      problem = this.#wordsFor(err);
    }
    return { isRunning: running !== null, chosen, models: shown(await Promise.all((running?.models ?? []).map(this.#kept))), download: this.#progress(), problem: this.#failed ?? problem };
  }

  async download(name: string): Promise<void> {
    if (this.#download || !isOffered(name)) return;
    const stop = new AbortController();
    this.#download = { name, done: 0, total: 0, stop };
    this.#failed = null;
    await this.#tell();
    try {
      await this.#deps.ollama.download(name, {
        signal: stop.signal,
        onProgress: ({ done, total }) => {
          this.#download = { name, done, total, stop };
          this.#tellProgress();
        },
      });
    } catch (err) {
      if (!stop.signal.aborted) this.#failed = this.#wordsFor(err);
    }
    this.#download = null;
    await this.#tell();
  }

  cancel(): void {
    this.#download?.stop.abort();
  }

  /** The chosen model is given a command as the voice would, and nothing is done of what it answers. */
  async tryIt(): Promise<ModelTry> {
    const from = this.#deps.now();
    try {
      const { calls } = await this.#deps.understand(SAID);
      if (calls.at(0)?.name !== TOOL) return { ok: false, said: SAID, error: 'The model answered, but did not understand the command. Choose another one.' };
      return { ok: true, said: SAID, ms: this.#deps.now() - from };
    } catch (err) {
      return { ok: false, said: SAID, error: this.#wordsFor(err) };
    }
  }

  /** With where it is, when that can be told: a model that cannot say it is shown all the same. */
  readonly #kept = async (model: InstalledModel): Promise<Kept> => {
    try {
      return { ...model, files: seen(await this.#deps.ollama.filesOf(model.name)) };
    } catch {
      return { ...model, files: [] };
    }
  };

  async #check(chosen: string): Promise<void> {
    const { callsTools } = await this.#deps.ollama.abilitiesOf(chosen);
    if (!callsTools) throw new ModelProblem('no-tools', 'The model cannot call tools');
  }

  async #tell(): Promise<void> {
    this.#told = await this.state();
    this.#toldAt = this.#deps.now();
    this.#deps.changed(this.#told);
  }

  #tellProgress(): void {
    if (!this.#told || this.#deps.now() - this.#toldAt < EVERY_MS) return;
    this.#toldAt = this.#deps.now();
    this.#deps.changed({ ...this.#told, download: this.#progress() });
  }

  #progress(): ModelDownload | null {
    if (!this.#download) return null;
    const { name, done, total } = this.#download;
    return { name, done, total };
  }

  #wordsFor(err: unknown): string {
    if (err instanceof ModelProblem) return err.forUser;
    this.#deps.log.error('[voice] Ollama:', messageOf(err));
    return 'Ollama could not be asked.';
  }
}
