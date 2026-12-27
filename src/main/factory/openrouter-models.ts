// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// openrouter-models.ts: the models OpenRouter offers, for the settings of the factory. GET /api/v1/models is public (no key) and
// big (about 1 MB), so what the settings show is only the fields of ProviderModel, kept in a file in the app's data folder for
// an hour; "refresh" reads it again, and when the network or the answer fails the last copy is given back with its date.
//   - free: the id ends in `:free`, both prices are 0 and the model has no price per request (the music models have one);
//   - left out: routers (a negative price: the cost cannot be worked out), models with no text output, models whose
//     expiration date has passed, and an alias (`~family/name-latest`) whose model is in the list too (the exact id repeats
//     its results); an alias whose model is not there stays, once.

import fs from 'node:fs';
import path from 'node:path';
import type { ProviderModel } from '../../common/factory/types';
import type { FactoryModels } from '../../common/ipc/factory-api';
import { fieldsOf, messageOf, isList } from '../../common/unknown-values';

type Dict = Record<string, unknown>;

interface ModelsDeps {
  /** The global fetch, or a stand-in. */
  fetch: (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  /** The file that keeps the last copy (in the app's data folder). */
  file: string;
  now: () => number;
}

const URL_MODELS = 'https://openrouter.ai/api/v1/models';
const TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20_000;
const PER_MILLION = 1_000_000;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const words = (value: unknown): string[] => (isList(value) ? value.filter((one): one is string => typeof one === 'string') : []);

/** A price in USD per token as a number, or null when it is not a plain one. */
function priceOf(value: unknown): number | null {
  const number = typeof value === 'string' || typeof value === 'number' ? Number(value) : Number.NaN;
  return Number.isFinite(number) ? number : null;
}

/** Dollars per million tokens (rounded to the cent of a cent of a cent, so 0.000000084 reads 0.084). */
const perMillion = (price: number | null): number | null => (price === null ? null : Math.round(price * PER_MILLION * 1e6) / 1e6);

interface Prices {
  prompt: number | null;
  completion: number | null;
  /** What one request costs besides the tokens (the music models have one). */
  perRequest: number;
}

function pricesOf(raw: Dict): Prices {
  const pricing = isDict(raw.pricing) ? raw.pricing : {};
  return { prompt: priceOf(pricing.prompt), completion: priceOf(pricing.completion), perRequest: priceOf(pricing.request) ?? 0 };
}

/** A router (a negative price: the cost cannot be worked out) or a model that does not write text is left out. */
function leftOut(raw: Dict, prices: Prices): boolean {
  const outputs = words(isDict(raw.architecture) ? raw.architecture.output_modalities : undefined);
  const negative = [prices.prompt, prices.completion].some((price) => price !== null && price < 0);
  return negative || (outputs.length > 0 && !outputs.includes('text'));
}

/** What a model says about itself besides its prices. */
function detailsOf(raw: Dict, id: string): Pick<ProviderModel, 'name' | 'contextLength' | 'tools' | 'structuredOutputs'> & { expiresAt?: string } {
  const parameters = words(raw.supported_parameters);
  const expires = typeof raw.expiration_date === 'string' && raw.expiration_date !== '' ? raw.expiration_date : null;
  return {
    name: typeof raw.name === 'string' && raw.name !== '' ? raw.name : id,
    contextLength: typeof raw.context_length === 'number' && raw.context_length > 0 ? raw.context_length : null,
    tools: parameters.includes('tools'),
    structuredOutputs: parameters.includes('structured_outputs'),
    ...(expires === null ? {} : { expiresAt: expires }),
  };
}

/** The model as the settings show it, or null for one that is left out. */
function modelOf(raw: unknown): ProviderModel | null {
  if (!isDict(raw) || typeof raw.id !== 'string' || raw.id === '') return null;
  const prices = pricesOf(raw);
  if (leftOut(raw, prices)) return null;
  return {
    id: raw.id,
    free: raw.id.endsWith(':free') && prices.prompt === 0 && prices.completion === 0 && prices.perRequest <= 0,
    promptUsd: perMillion(prices.prompt),
    completionUsd: perMillion(prices.completion),
    ...detailsOf(raw, raw.id),
  };
}

/** What an alias points at: the slug of its model, and the `:variant` of its own id. */
function aliasKey(raw: Dict): string | null {
  const target = isDict(raw.alias_target) ? raw.alias_target : null;
  if (target === null || typeof target.slug !== 'string' || typeof raw.id !== 'string') return null;
  const variant = raw.id.includes(':') ? raw.id.slice(raw.id.indexOf(':')) : '';
  return target.slug + variant;
}

/** The models of an answer of the API: the usable ones, each model once. */
function modelsOf(answer: unknown): ProviderModel[] {
  const raw = isDict(answer) && isList(answer.data) ? answer.data.filter(isDict) : [];
  const ids = new Set(raw.filter((one) => aliasKey(one) === null).map((one) => one.id));
  const seen = new Set<string>();
  const models: ProviderModel[] = [];
  for (const one of raw) {
    const key = aliasKey(one);
    if (key !== null && (ids.has(key) || seen.has(key))) continue;
    if (key !== null) seen.add(key);
    const model = modelOf(one);
    if (model !== null) models.push(model);
  }
  return models;
}

/** The models whose expiration date has not passed. */
const current = (models: ProviderModel[], now: number): ProviderModel[] => models.filter((model) => model.expiresAt === undefined || Date.parse(model.expiresAt) > now || Number.isNaN(Date.parse(model.expiresAt)));

interface Copy {
  readAt: string;
  models: ProviderModel[];
}

const numberOrNull = (value: unknown): boolean => value === null || (typeof value === 'number' && Number.isFinite(value));

/** The kinds of a stored model's fields: a check for each. */
const STORED_FIELDS: Record<string, (value: unknown) => boolean> = {
  id: (value) => typeof value === 'string',
  name: (value) => typeof value === 'string',
  free: (value) => typeof value === 'boolean',
  contextLength: numberOrNull,
  promptUsd: numberOrNull,
  completionUsd: numberOrNull,
  tools: (value) => typeof value === 'boolean',
  structuredOutputs: (value) => typeof value === 'boolean',
};

/** Whether an entry has the fields of a model, each of its kind. */
const isStored = (raw: unknown): raw is ProviderModel => isDict(raw) && Object.entries(STORED_FIELDS).every(([field, valid]) => valid(raw[field])) && (raw.expiresAt === undefined || typeof raw.expiresAt === 'string');

/** A model as the copy on disk keeps it, or null for an entry that is not one (the file is not trusted). */
function storedOf(raw: unknown): ProviderModel | null {
  if (!isStored(raw)) return null;
  const { id, name, free, contextLength, promptUsd, completionUsd, tools, structuredOutputs, expiresAt } = raw;
  return { id, name, free, contextLength, promptUsd, completionUsd, tools, structuredOutputs, ...(expiresAt === undefined ? {} : { expiresAt }) };
}

function readCopy(file: string): Copy | null {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isDict(parsed) || typeof parsed.readAt !== 'string' || !isList(parsed.models) || Number.isNaN(Date.parse(parsed.readAt))) return null;
    return { readAt: parsed.readAt, models: parsed.models.map(storedOf).filter((one): one is ProviderModel => one !== null) };
  } catch {
    return null;
  }
}

/** Keeps the copy; a copy that cannot be written only costs the next start a read. */
function writeCopy(file: string, copy: Copy): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(copy));
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // Nothing to do about it here.
  }
}

/** Reads the list from OpenRouter: the models, or the reason it failed. */
async function download(deps: ModelsDeps): Promise<ProviderModel[] | string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const answer = await deps.fetch(URL_MODELS, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!answer.ok) return `OpenRouter answered ${answer.status}.`;
    const models = modelsOf(await answer.json());
    return models.length > 0 ? models : 'OpenRouter sent a list with no model in it.';
  } catch (error) {
    return fieldsOf(error).name === 'AbortError' ? 'OpenRouter did not answer in time.' : `OpenRouter could not be reached (${messageOf(error)}).`;
  } finally {
    clearTimeout(timer);
  }
}

/** The service of the model list: `list({ refresh })` gives the models, a copy kept an hour, the older copy when reading fails. */
function createOpenRouterModels(deps: ModelsDeps): { list: (options: { refresh?: boolean }) => Promise<FactoryModels | { error: string }> } {
  let reading: Promise<FactoryModels | { error: string }> | null = null;

  async function read(): Promise<FactoryModels | { error: string }> {
    const copy = readCopy(deps.file);
    const fresh = copy !== null && deps.now() - Date.parse(copy.readAt) < TTL_MS;
    return fresh ? { models: current(copy.models, deps.now()), readAt: copy.readAt, stale: false } : reload(copy);
  }

  async function reload(copy: Copy | null): Promise<FactoryModels | { error: string }> {
    const got = await download(deps);
    if (typeof got === 'string') {
      return copy === null ? { error: `The model list could not be read: ${got}` } : { models: current(copy.models, deps.now()), readAt: copy.readAt, stale: true };
    }
    const next = { readAt: new Date(deps.now()).toISOString(), models: got };
    writeCopy(deps.file, next);
    return { models: current(next.models, deps.now()), readAt: next.readAt, stale: false };
  }

  return {
    list({ refresh = false } = {}) {
      if (reading !== null) return reading;
      const run = refresh ? reload(readCopy(deps.file)) : read();
      reading = run.finally(() => {
        reading = null;
      });
      return reading;
    },
  };
}

export { createOpenRouterModels, modelsOf };
export type { ModelsDeps };
