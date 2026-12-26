// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings table holds of a project's merge queue: `mergeQueue:<projectId>` (off unless it is turned on) and
// `mergeQueueRead:<projectId>`, how far the events of the queue have been read, `mergeQueueSent:<projectId>`, the
// entries of its sessions whose outcome is not told yet, and `mergeQueueAutoFixer:<projectId>`, whether a fixer starts by
// itself (off unless it is turned on). All go with the project.

import { fieldsOf, isList } from '../../common/unknown-values';

export type Landing = 'direct' | 'integration' | 'approve';
export type Strategy = 'merge' | 'cherry-pick';

/** What Axiboard wrote in the repository when the queue was turned on: turning it off takes back this and nothing else. */
export interface Written {
  config: string | null;
  exclude: boolean;
  /** The hooks by name, as written. */
  hooks: Record<string, string>;
}

/** Which engine runs a queue: git-mq, or the app's own (native/). */
export type EngineKind = 'git-mq' | 'native';

export interface QueueSettings {
  /** Chosen when the queue is turned on, and kept until it is turned off: left out for git-mq. */
  engine?: 'native';
  enabled: boolean;
  repository: string | null;
  landing: Landing;
  strategy: Strategy;
  /** The branch the queue was set up to land on: it is not drained when it would land elsewhere. */
  target: string | null;
  written: Written | null;
}

/** The newest event delivered: its time, and the events given that are still close to it. */
export interface Cursor {
  at: number;
  seen: string[];
}

export interface SettingsStore {
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): void;
  deleteSetting(key: string): void;
}

const KEY = 'mergeQueue:';
const CURSOR_KEY = 'mergeQueueRead:';
const SENT_KEY = 'mergeQueueSent:';
const AUTO_KEY = 'mergeQueueAutoFixer:';
const LANDINGS: readonly Landing[] = ['direct', 'integration', 'approve'];

const textsOf = (value: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(fieldsOf(value)).filter((row): row is [string, string] => typeof row[1] === 'string'));

function writtenOf(value: unknown): Written | null {
  if (!value) return null;
  const { config, exclude, hooks } = fieldsOf(value);
  return { config: typeof config === 'string' ? config : null, exclude: exclude === true, hooks: textsOf(hooks) };
}

export function readSettings(store: SettingsStore, projectId: string): QueueSettings {
  const saved = fieldsOf(store.getSetting(KEY + projectId));
  const repository = typeof saved.repository === 'string' && saved.repository ? saved.repository : null;
  return {
    ...(saved.engine === 'native' ? { engine: 'native' as const } : {}),
    enabled: saved.enabled === true && repository !== null,
    repository,
    landing: LANDINGS.find(landing => landing === saved.landing) ?? 'direct',
    strategy: saved.strategy === 'cherry-pick' ? 'cherry-pick' : 'merge',
    target: typeof saved.target === 'string' ? saved.target : null,
    written: writtenOf(saved.written),
  };
}

export function saveSettings(store: SettingsStore, projectId: string, settings: QueueSettings): void {
  store.setSetting(KEY + projectId, settings);
}

export function readCursor(store: SettingsStore, projectId: string): Cursor | null {
  const { at, seen } = fieldsOf(store.getSetting(CURSOR_KEY + projectId));
  if (typeof at !== 'number' || !isList(seen)) return null;
  return { at, seen: seen.filter((key): key is string => typeof key === 'string') };
}

export function saveCursor(store: SettingsStore, projectId: string, cursor: Cursor): void {
  store.setSetting(CURSOR_KEY + projectId, cursor);
}

export function forgetCursor(store: SettingsStore, projectId: string): void {
  store.deleteSetting(CURSOR_KEY + projectId);
}

/** By entry id, the `name@squad` of the session to tell. */
export function readSent(store: SettingsStore, projectId: string): Record<string, string> {
  return textsOf(store.getSetting(SENT_KEY + projectId));
}

export function saveSent(store: SettingsStore, projectId: string, sent: Record<string, string>): void {
  store.setSetting(SENT_KEY + projectId, sent);
}

export function forgetSent(store: SettingsStore, projectId: string, entryId: string): void {
  const sent = readSent(store, projectId);
  if (!Object.hasOwn(sent, entryId)) return;
  saveSent(store, projectId, Object.fromEntries(Object.entries(sent).filter(([id]) => id !== entryId)));
}

export const readAutoFixer = (store: SettingsStore, projectId: string): boolean => store.getSetting(AUTO_KEY + projectId) === true;

export function saveAutoFixer(store: SettingsStore, projectId: string, on: boolean): void {
  store.setSetting(AUTO_KEY + projectId, on);
}

export function forgetAutoFixer(store: SettingsStore, projectId: string): void {
  store.deleteSetting(AUTO_KEY + projectId);
}

export function forgetSettings(store: SettingsStore, projectId: string): void {
  store.deleteSetting(KEY + projectId);
  forgetCursor(store, projectId);
  forgetAutoFixer(store, projectId);
  store.deleteSetting(SENT_KEY + projectId);
}
