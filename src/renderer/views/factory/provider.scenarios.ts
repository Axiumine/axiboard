// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The providers, models and runs the provider tests share.
import type { FactorySettings, ProviderModel, ProviderStatus } from '../../../common/factory/types';
import { settingsOf } from './panels.scenarios';

/** What this computer has: Codex logged in with a ChatGPT plan and OpenCode installed, unless `over` says otherwise. */
export function statusOf(over: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    codex: { available: true, version: '0.9.1', auth: 'chatgpt', supported: true },
    opencode: { available: true, version: '1.2.3' },
    openrouterKey: false,
    ...over,
  };
}

/** Settings where the project offers OpenCode and agreed to Codex and OpenCode. */
export const consentedSettings = (over: Partial<FactorySettings> = {}): FactorySettings => settingsOf({ opencodeOffered: true, providerConsents: { codex: '2026-12-18T10:00:00.000Z', opencode: '2026-12-18T10:00:00.000Z', opencodeBuilder: '2026-12-18T10:00:00.000Z' }, ...over });

export function modelOf(over: Partial<ProviderModel> = {}): ProviderModel {
  return {
    id: 'acme/coder',
    name: 'Acme Coder',
    free: false,
    contextLength: 128_000,
    promptUsd: 0.4,
    completionUsd: 1.2,
    tools: true,
    structuredOutputs: true,
    ...over,
  };
}

/** A promise the test settles when it wants to. */
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
