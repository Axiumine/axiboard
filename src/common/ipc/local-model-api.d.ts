// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { StoredFile } from '../stored-file';

/** A model in Settings › Voice: one that Ollama has on this computer, or one that is offered to download. */
export interface ShownModel {
  name: string;
  /** On the disk; of one that is not there, about how much it will be. */
  bytes: number;
  isInstalled: boolean;
  /** Of one that is offered: what to expect of it. '' for the user's own. */
  about: string;
  /** Where Ollama keeps it. None for one that is not there, or whose files Axiboard may not see. */
  files: StoredFile[];
}

export interface ModelDownload {
  name: string;
  done: number;
  /** 0 until Ollama says it. */
  total: number;
}

/** The local model as Settings › Voice shows it (src/main/local-model/setup.ts). */
export interface LocalModelState {
  /** Ollama answers, on this computer. Without it dictation and the commands said word by word still work. */
  isRunning: boolean;
  /** '' when no model is chosen. */
  chosen: string;
  models: ShownModel[];
  download: ModelDownload | null;
  /** Why the chosen model cannot be used, or the last download did not end, in words for the user. */
  problem: string | null;
}

/** A sentence the model was given to understand, with nothing done of it: `said` is what it was, and `error` why it failed. */
export type ModelTry = { ok: true; said: string; ms: number } | { ok: false; said: string; error: string };

/** The part of window.api for the local model. */
export interface LocalModelApi {
  /** Null for a page that is not the app's. */
  getLocalModel(): Promise<LocalModelState | null>;
  /** One of those that are offered. Over when it is there; what goes wrong is in the state. */
  downloadLocalModel(name: string): Promise<void>;
  /** What came of it is kept: the next download goes on from there. */
  cancelLocalModelDownload(): Promise<void>;
  tryLocalModel(): Promise<ModelTry | null>;
  onLocalModelChanged: (callback: (state: LocalModelState) => void) => () => void;
}
