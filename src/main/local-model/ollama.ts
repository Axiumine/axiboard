// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ollama as the app uses it: what it has, whether a model may be asked, an
// answer, a download. Everything the voice says to a model goes through here,
// and only to a model that runs on this computer and leaves nothing of it on
// the disk: the checks are made in this order, before anything is sent to it,
// at every request.
import dns from 'node:dns/promises';
import path from 'node:path';
import { fieldsOf, isList } from '../../common/unknown-values';
import { endpointOf, type Endpoint, type Lookup } from './address';
import { chat, type ChatAnswer, type ChatRequest } from './chat';
import { isCloudName, isModelName, isRemote, isSameModel, staysInMemory } from './names';
import { ModelProblem, problem } from './problem';
import { ask, askOnce } from './wire';

export interface InstalledModel {
  name: string;
  bytes: number;
}
/** What a model can do besides writing. */
export interface Abilities {
  callsTools: boolean;
  sees: boolean;
  reasons: boolean;
}
export interface Running {
  version: string;
  models: InstalledModel[];
}
export interface DownloadStep {
  done: number;
  total: number;
}

export interface OllamaDeps {
  /** As OLLAMA_HOST is written; none for where Ollama is by itself. */
  address: () => string | undefined;
  lookup?: Lookup;
}

/** What is kept of a model once it was asked for. */
interface About {
  abilities: Abilities;
  files: string[];
}

/** A line of a Modelfile that names a file of the model. */
const FROM = /^FROM (.+)$/gm;

/** For what Ollama answers at once. */
const SOON_MS = 5000;

const lookupAll: Lookup = (hostname) => dns.lookup(hostname, { all: true });
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const has = (capabilities: unknown, name: string): boolean => isList(capabilities) && capabilities.includes(name);

export class Ollama {
  readonly #deps: OllamaDeps;
  /** What each model can do and is made of, by its digest: it is asked once, and again when the model is another. */
  readonly #known = new Map<string, About>();

  constructor(deps: OllamaDeps) {
    this.#deps = deps;
  }

  /** Its version and the models it has here, without those that are never asked; null when it does not answer. */
  async running(): Promise<Running | null> {
    try {
      const endpoint = await this.#endpoint();
      const { version } = await askOnce(endpoint, { path: '/api/version', signal: AbortSignal.timeout(SOON_MS) });
      const models = await this.#listed(endpoint);
      return { version: text(version), models: models.filter(({ name, said }) => !isCloudName(name) && !isRemote(said) && staysInMemory(said)).map(({ name, bytes }) => ({ name, bytes })) };
    } catch (err) {
      if (err instanceof ModelProblem && (err.code === 'offline' || err.code === 'cancelled')) return null;
      throw err;
    }
  }

  /** What a model of this computer can do. One that is not here, or is never asked, ends in a problem. */
  async abilitiesOf(name: string): Promise<Abilities> {
    return (await this.#checked(name)).abilities;
  }

  /** The files of this computer that a model is made of. */
  async filesOf(name: string): Promise<string[]> {
    return (await this.#checked(name)).files;
  }

  /** An answer of a model, which must be able to call tools when it is given some. */
  async chat(request: ChatRequest, how: { signal: AbortSignal; onText?: (soFar: string) => void }): Promise<ChatAnswer> {
    const { endpoint, abilities } = await this.#checked(request.model);
    if (request.tools && !abilities.callsTools) problem('no-tools', 'The model cannot call tools');
    return chat(endpoint, request, how);
  }

  /** Takes a model out of the memory; nothing when it is not in it, or Ollama is gone. */
  async unload(name: string): Promise<void> {
    if (isCloudName(name)) return;
    try {
      const endpoint = await this.#endpoint();
      const { models } = await askOnce(endpoint, { path: '/api/ps', signal: AbortSignal.timeout(SOON_MS) });
      const isLoaded = isList(models) && models.some((model) => isSameModel(text(fieldsOf(model).name), name));
      if (isLoaded) await askOnce(endpoint, { path: '/api/generate', body: { model: name, keep_alive: 0, stream: false }, signal: AbortSignal.timeout(SOON_MS) });
    } catch (err) {
      if (!(err instanceof ModelProblem)) throw err;
    }
  }

  /** Has Ollama download a model. What is there already is kept, also when it is cancelled: the next time goes on from it. */
  async download(name: string, { signal, onProgress }: { signal: AbortSignal; onProgress: (step: DownloadStep) => void }): Promise<void> {
    if (isCloudName(name) || !isModelName(name)) problem('cloud', 'Not a model to download');
    const parts = new Map<string, DownloadStep>();
    for await (const line of ask(await this.#endpoint(), { path: '/api/pull', body: { model: name, stream: true }, signal })) {
      if (line.status === 'success') return;
      const digest = text(line.digest);
      if (digest) parts.set(digest, { done: Number(line.completed ?? 0), total: Number(line.total ?? 0) });
      const all = [...parts.values()];
      onProgress({ done: all.reduce((sum, { done }) => sum + done, 0), total: all.reduce((sum, { total }) => sum + total, 0) });
    }
    problem('failed', 'The download has no end');
  }

  #endpoint(): Promise<Endpoint> {
    return endpointOf(this.#deps.address(), this.#deps.lookup ?? lookupAll);
  }

  async #listed(endpoint: Endpoint): Promise<{ name: string; bytes: number; digest: string; said: unknown }[]> {
    const { models } = await askOnce(endpoint, { path: '/api/tags', signal: AbortSignal.timeout(SOON_MS) });
    return (isList(models) ? models : []).map((said) => {
      const { name, size, digest } = fieldsOf(said);
      return { name: text(name), bytes: Number(size ?? 0), digest: text(digest), said };
    });
  }

  /** The address, then the name, then what Ollama has here, and only then a question about the model itself. */
  async #checked(name: string): Promise<About & { endpoint: Endpoint }> {
    const endpoint = await this.#endpoint();
    if (isCloudName(name) || !isModelName(name)) return problem('cloud', 'The model runs on a server');
    const model = (await this.#listed(endpoint)).find((listed) => isSameModel(listed.name, name)) ?? problem('missing', 'Ollama does not have the model');
    if (isRemote(model.said)) return problem('cloud', 'The model stands for one on a server');
    if (!staysInMemory(model.said)) return problem('on-disk', 'Its format is not GGUF');
    const known = this.#known.get(model.digest);
    if (known) return { endpoint, ...known };
    const shown = await askOnce(endpoint, { path: '/api/show', body: { model: model.name }, signal: AbortSignal.timeout(SOON_MS) });
    if (isRemote(shown)) return problem('cloud', 'The model stands for one on a server');
    const { capabilities, modelfile } = shown;
    const abilities = { callsTools: has(capabilities, 'tools'), sees: has(capabilities, 'vision'), reasons: has(capabilities, 'thinking') };
    const files = [...text(modelfile).matchAll(FROM)].map(([, from = '']) => from.trim()).filter((from) => path.isAbsolute(from));
    this.#known.set(model.digest, { abilities, files });
    return { endpoint, abilities, files };
  }
}
