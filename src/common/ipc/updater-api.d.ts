// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/**
 * How this copy of the app gets a new version: `auto`, it downloads and installs it; `manual`, it says there is one and
 * opens its page (a Mac build without Axiboard's certificate, which macOS would not let it replace); `off`, it does not
 * look for one (run from its source, or a test package).
 */
export type UpdateMode = 'auto' | 'manual' | 'off';

export type UpdatePhase = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'failed';

/**
 * What Axiboard Server says a phase is at, where electron-updater has no event: `checking`, a download is whole and where
 * it comes from is being checked; `asking`, an install waits for a person's answer.
 */
export type UpdateStep = 'checking' | 'asking';

export interface UpdaterState {
  mode: UpdateMode;
  phase: UpdatePhase;
  /** The new version, from `available` on. */
  version?: string;
  /** How much of it is downloaded. */
  percent?: number;
  /** Where in `downloading` or `installing` it is. */
  step?: UpdateStep;
  /** Why the last step failed, in words to show. */
  problem?: string;
  /** What else to read before the next step: Axiboard Server's command for a copy that cannot install, and its checks. */
  details?: string;
}

/** The part of window.api for the app's own updates (src/main/app-updates.ts; types.d.ts has the rest). */
export interface UpdaterApi {
  getUpdaterState(): Promise<UpdaterState>;
  updaterCheck(): Promise<void>;
  /** Downloads the new version, or opens its page when this copy cannot install it. */
  updaterDownload(): Promise<void>;
  /** Restarts into the downloaded version, once what would be lost was asked about. */
  updaterInstall(): Promise<void>;
  onUpdaterEvent(callback: (state: UpdaterState) => void): () => void;
}
