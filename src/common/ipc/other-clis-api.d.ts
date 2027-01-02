// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { CliSpec, SavedAnswer, SavedCli } from '../other-clis';

/** The part of window.api for the CLIs the user added (src/main/ipc/other-clis.ts). For this computer's windows only. */
export interface OtherClisApi {
  getOtherClis(): Promise<SavedCli[]>;
  /** Adds one when `id` is null. */
  saveOtherCli(id: string | null, spec: CliSpec): Promise<SavedAnswer>;
  removeOtherCli(id: string): Promise<void>;
  onOtherClisChanged: (callback: () => void) => () => void;
}
