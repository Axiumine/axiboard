// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers the calls of window.api (types.d.ts) that the GitLab views make.

/** What main answers a call about GitLab: a result, or an error in words (the views type the fields they read). */
export interface GitlabAnswer {
  ok?: boolean;
  error?: string;
  code?: string;
  [field: string]: unknown;
}
