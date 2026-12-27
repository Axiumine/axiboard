// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The view's window.api wrapper: degrades gracefully if the preload bridge doesn't expose a given call yet (a leaf
// module: state.ts re-exports it).
import type { GgApiResult } from './types';
import { pageApi } from './shared/page-api';

export function gitGraphApi(name: string, ...args: unknown[]): Promise<GgApiResult> {
  const api = pageApi();
  if (!api || !isApiCall(api[name])) {
    return Promise.resolve({ error: `${name} is not available yet` });
  }
  return api[name](...args);
}

/** A member of window.api as this view calls it: by name, answering with the fields of GgApiResult. */
const isApiCall = (member: unknown): member is (...args: unknown[]) => Promise<GgApiResult> => typeof member === 'function';
