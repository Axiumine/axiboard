// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change made through one of the app's own handlers, as a window makes it,
// so that the windows and the phones hear of it.

import { fieldsOf } from '../../common/unknown-values';
import type { ManageSources } from './manage-types';

/** Calls the handler, and returns why it did not do it, or null. */
export async function refusedBy(ask: ManageSources['ask'], channel: string, ...args: unknown[]): Promise<string | null> {
  const { error } = fieldsOf(await ask(channel, ...args));
  return typeof error === 'string' && error ? error : null;
}
