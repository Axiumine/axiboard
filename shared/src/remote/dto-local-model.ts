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
}
