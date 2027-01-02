// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last message of a closed session, as the list and the cards show it.
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';

/** '' until the computer has read it, and from an engine that does not give it. */
export async function readPreview(link: Link, sessionId: string): Promise<string> {
  if (!link.has('get-session-previews')) return '';
  const preview = fieldsOf(await link.request('get-session-previews', [sessionId]))[sessionId];
  return typeof preview === 'string' ? preview : '';
}
