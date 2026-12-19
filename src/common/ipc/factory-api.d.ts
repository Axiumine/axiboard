// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { FactoryAskAnswer, FactoryAutonomy, FactoryLevel, FactorySettings, FactorySource, FactoryState, HumanAction, ProviderModel, WorkItem } from '../factory/types';

/** What the Factory tab asks of the engine (src/main/factory/ipc.ts). */
export type FactoryActionRequest =
  | { op: 'enqueue'; keys: string[]; level?: FactoryLevel; folder?: string }
  | { op: 'job'; jobId: string; action: HumanAction }
  | { op: 'pause'; on: boolean }
  | { op: 'stop-all' }
  | { op: 'mark'; key: string; on: boolean }
  | { op: 'consent'; what: 'enable' | 'autopilot' | 'merge' | 'unprotected'; typed?: string }
  | { op: 'revoke'; what: 'enable' | 'autopilot' | 'merge' | 'unprotected' }
  /** Consent that the project's code may go to Codex (OpenAI) or through OpenCode to the provider of each model; revoking puts its stages back on Claude Code. */
  | { op: 'provider-consent'; provider: 'codex' | 'opencode'; on: boolean }
  /** The project offers OpenCode (experimental), or stops: off until turned on, and turning it off takes its consent back and puts its stages on Claude Code. Never from a phone. */
  | { op: 'opencode-offered'; on: boolean }
  /** The OpenRouter key, kept encrypted in the app for every project (null forgets it); it is never sent back. */
  | { op: 'provider-key'; provider: 'openrouter'; key: string | null }
  /** The level of autonomy, confirmed in its dialog (the project's name typed for merge); runNow runs the queue at once. */
  | { op: 'autonomy'; to: FactoryAutonomy; typed?: string; runNow?: boolean }
  /** A bot whose label may start an issue by itself, learned from an issue it labeled. */
  | { op: 'trust-bot'; login: string }
  /** The user looked at the tab: the report starts again from now. */
  | { op: 'seen' }
  | { op: 'open-session'; jobId: string };

/** `autonomy`: the levels a change of autonomy went between. */
export type FactoryAnswer = { ok: true; jobs?: string[]; autonomy?: { from: FactoryAutonomy; to: FactoryAutonomy } } | { error: string };

/** Whether a folder can take factory jobs, and how far they may go. */
export interface FactoryPreflight {
  ok: boolean;
  /** The folder has no GitHub remote: jobs end at a ready branch. */
  local: boolean;
  maxLevel: FactoryLevel | null;
  repo: string | null;
  /** `blocking: false` marks a note: when it is not ok it does not hold the folder back (the default is blocking). */
  items: { key: string; ok: boolean; text: string; blocking?: boolean }[];
}

/** A provider's model list: the models, when it was read, and whether it is an older copy because reading failed. */
export interface FactoryModels {
  models: ProviderModel[];
  readAt: string;
  stale: boolean;
}

/** The part of window.api for the software factory (types.ts has the rest). */
export interface FactoryApi {
  getFactoryState(projectId: string): Promise<FactoryState | { error: string }>;
  getFactoryWorkItems(projectId: string, source: FactorySource): Promise<WorkItem[] | { error: string }>;
  factoryAction(projectId: string, action: FactoryActionRequest): Promise<FactoryAnswer>;
  saveFactorySettings(projectId: string, patch: Partial<FactorySettings>): Promise<{ ok: true; settings: FactorySettings } | { error: string }>;
  /** The job's file names, and the text of `name` when one is asked for ('' asks only for the names). */
  readFactoryJobFile(projectId: string, jobId: string, name: string): Promise<{ names: string[]; text: string | null } | { error: string }>;
  factoryPreflight(projectId: string, folder: string): Promise<FactoryPreflight | { error: string }>;
  /** The models OpenRouter offers (a copy kept an hour; refresh reads it again), newest copy first when the network fails. */
  factoryModels(provider: 'openrouter', options: { refresh?: boolean }): Promise<FactoryModels | { error: string }>;
  /** Ask the factory a question in plain words; it may propose one action, which runs only through factoryAction. */
  askFactory(projectId: string, text: string): Promise<FactoryAskAnswer | { error: string }>;
  /** A project's factory changed: read its state again. */
  onFactoryChanged(callback: (projectId: string) => void): () => void;
}
