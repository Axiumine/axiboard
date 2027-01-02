// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local models of the computer, as get-local-model tells them (src/main/remote-local-model.ts).

export interface LocalModelsDto {
  /** Ollama answers, on the computer. */
  isRunning: boolean;
  /** Why the chosen model cannot be used, in words for the user. */
  problem: string | null;
  /** Those the computer has. */
  models: { name: string; bytes: number }[];
  /** Those and the ones that are offered, with what each is good for; none from an older desktop. */
  all?: LocalModelDto[];
  /** The download that is under way; `total` is 0 until it is known. */
  download?: { name: string; done: number; total: number } | null;
}

export interface LocalModelDto {
  name: string;
  /** On the disk, or about how much there is to download. */
  bytes: number;
  about: string;
  isInstalled: boolean;
}

/** A command given to the chosen model, in which nothing is done. */
export type LocalModelTry = { ok: true; said: string; ms: number } | { ok: false; said: string; error: string };
