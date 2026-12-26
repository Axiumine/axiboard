// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api, which the Git Graph's views read when called (a method is called through the object, so its `this` is kept).

import type { WindowApi } from '../../../../common/ipc/types';

/** window.api as these views call it: the members whose answer they read, and any other by its name. */
export interface PageApi {
  writeClipboard?(text: unknown): unknown;
  openExternal?(url: unknown): unknown;
  runGitGraphAction?: WindowApi['runGitGraphAction'];
  saveGitGraphArchive?: WindowApi['saveGitGraphArchive'];
  getGitGraphTagDetails?: WindowApi['getGitGraphTagDetails'];
  [name: string]: ((...args: unknown[]) => unknown) | undefined;
}

const isPageApi = (api: unknown): api is PageApi => typeof api === 'object' && api !== null;

export function pageApi(): PageApi | undefined {
  if (typeof window === 'undefined') return undefined;
  const api: unknown = window.api;
  return isPageApi(api) ? api : undefined;
}
