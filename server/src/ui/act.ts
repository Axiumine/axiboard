// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A call that does something: the engine says why it did not in its answer ({ error } or { ok: false }), and a view
// wants that as an error, as the phone app does (companion/src/projects/queries.ts, `act`).
import type { Params, RemoteMethod, Result } from '@axiboard/shared/remote/contract';
import type { Link } from '../link/link';

export async function act<M extends RemoteMethod>(link: Link, method: M, ...params: Params<M>): Promise<Result<M>> {
  const result = await link.request(method, ...params);
  if (result && typeof result === 'object') {
    const answer = result as { ok?: unknown; error?: unknown };
    if (typeof answer.error === 'string' && answer.error) throw new Error(answer.error);
    if (answer.ok === false) throw new Error('That did not work');
  }
  return result;
}
