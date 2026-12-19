// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipeline-raw.ts — what GitLab answers that is not JSON: a job's log (text with colour codes) and a job's
// artifacts (a zip). `glab api` prints the body as it is; the run asks for it as bytes.

import { validEndpoint, validHost } from './api';
import type { Target } from './api';
import { glabFailure, runGlab, thrownFailure } from './glab';
import type { GlabResult } from './glab';
import type { Failed } from './pipelines-common';

const BAD_REQUEST = 'This is not a request the app sends to GitLab.';

/** GET `endpoint` (relative to /api/v4) on the host of `target`, and the body as bytes: { ok, data } or why not. */
export async function getBytes(target: Pick<Target, 'host'>, endpoint: string, timeoutMs: number): Promise<{ ok: true; data: Buffer } | Failed> {
  if (!validHost(target.host) || !validEndpoint(endpoint)) return { error: BAD_REQUEST, code: 'glab-failed' };
  let result: GlabResult;
  try {
    result = await runGlab(['api', endpoint, '--hostname', target.host], { binary: true, timeoutMs });
  } catch (err) {
    return thrownFailure(err);
  }
  if (result.code !== 0) return glabFailure(result, target.host);
  return { ok: true, data: result.data ?? Buffer.alloc(0) };
}
