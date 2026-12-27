// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What OpenCode's service says about models and sessions, read and named for opencode-sessions.ts: its
// models and efforts, and the ids of the messages the app sends.

import crypto from 'crypto';
import { fieldsOf, isList } from '../common/unknown-values';

type Json = Record<string, unknown>;

/** A model as OpenCode names it: `{ providerID, id }`, with the effort as `variant`. */
export interface ModelRef {
  providerID: string;
  id: string;
  variant?: string;
}

/** A session as OpenCode has it, as far as it is read here. */
export interface SessionData {
  id?: unknown;
  parentID?: unknown;
  model?: { providerID?: unknown; id?: unknown; variant?: unknown } | null;
}

export interface ListedModel {
  id: string;
  variants: string[];
}

export const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
export const isSessionData = (value: unknown): value is SessionData => isObject(value);
/** The `data` of an answer's body, which may be anything. */
export const dataOf = (body: unknown): unknown => fieldsOf(body).data;

export const BAD_MODEL = 'The model must be "provider/model".';
export const BAD_EFFORT = 'The effort must be a name.';
export const EFFORT_ALONE = 'The effort needs its model, as "provider/model".';
// The design's sentences for a name the folder's list does not have, with at most 20 names of it.
const MAX_NAMES = 20;
const listed = (names: string[]): string => (names.length ? names.slice(0, MAX_NAMES).join(', ') : 'none');
// OpenCode lists its own free models (provider `opencode`) first: the names of the provider asked for come first, then
// the user's other providers', then OpenCode's.
const providerOf = (name: string): string => name.slice(0, name.indexOf('/'));
const OPENCODE_PROVIDER = 'opencode';
function byProvider(names: string[], model: string): string[] {
  const rank = (name: string): number => {
    if (providerOf(name) === providerOf(model)) return 0;
    return providerOf(name) === OPENCODE_PROVIDER ? 2 : 1;
  };
  return [...names].sort((a, b) => rank(a) - rank(b));
}
export const noModel = (model: string, names: string[]): string => `OpenCode has no model named "${model}" for this folder. Available: ${listed(byProvider(names, model))}.`;
export const noEffort = (model: string, effort: string, names: string[]): string => `The model "${model}" has no effort named "${effort}". Available: ${listed(names)}.`;

// A message id as OpenCode makes one: 12 hexadecimal digits of the time (its
// milliseconds times 4096, plus a count within the millisecond, the last 48
// bits), then 14 random letters and digits. OpenCode keeps a session's
// messages in the order of their ids: one made now comes after the others.
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
let idTime = 0;
let idCount = 0;
export function newMessageId(now: number = Date.now()): string {
  if (now !== idTime) {
    idTime = now;
    idCount = 0;
  }
  idCount += 1;
  const time = ((BigInt(now) * 0x1000n + BigInt(idCount)) % (1n << 48n)).toString(16).padStart(12, '0');
  return `msg_${time}${[...crypto.randomBytes(14)].map((byte) => BASE62[byte % 62]).join('')}`;
}

/** `{ providerID, id }` from "provider/model", or null. A model's own id may have slashes too. */
export function modelOf(name: unknown): ModelRef | null {
  if (typeof name !== 'string') return null;
  const slash = name.indexOf('/');
  if (slash <= 0 || slash === name.length - 1) return null;
  return { providerID: name.slice(0, slash), id: name.slice(slash + 1) };
}

/** "provider/model" from OpenCode's `{ providerID, id }`, or null. */
export function nameOf(model: unknown): string | null {
  return isObject(model) && typeof model.providerID === 'string' && typeof model.id === 'string' ? `${model.providerID}/${model.id}` : null;
}

export const isGiven = (value: unknown): boolean => value !== undefined && value !== null && value !== '';
export const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

/** The models of GET /api/model's list that can be used, as "provider/model" with their efforts. */
export function listedModels(data: unknown[]): ListedModel[] {
  return data.map(fieldsOf).flatMap((model) => {
    const id = nameOf(model);
    if (!id || model.enabled === false) return [];
    const variants = (isList(model.variants) ? model.variants : []).map((variant) => fieldsOf(variant).id);
    return [{ id, variants: variants.filter((variant): variant is string => typeof variant === 'string') }];
  });
}
export const isDone = (status: number): boolean => status >= 200 && status < 300;
