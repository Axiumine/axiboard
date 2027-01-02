// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** The notice that Claude runs in Bypass mode (src/main/bypass-notice.ts). */
export interface BypassNoticeApi {
  /** Whether it is to be shown: the mode is the one of the whole app, and the user has not answered yet. */
  getBypassNotice(): Promise<boolean>;
  /** The user keeps the mode: it is not shown again. */
  endBypassNotice(): Promise<void>;
}
