// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { parentPort } from 'worker_threads';
import type { Harness } from '../main/harnesses/types';
import type { TranscriptHarness } from '../main/transcript-reader';
import type { TranscriptRequest } from '../main/transcript-ops';
import { runTranscriptRequest } from '../main/transcript-ops';
// The harnesses are a CommonJS module (main.ts and the other workers require it): its exports are typed here by hand.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the module has no ES exports to import
const { getHarness } = require('../main/harnesses') as { getHarness: (harnessId?: string) => Harness };

if (!parentPort) throw new Error('read-conversation must run in a worker thread');
const port = parentPort;

/** One read: the answer goes back with the id of the request, or the reason it failed. */
async function answer(request: TranscriptRequest & { id: number }): Promise<void> {
  try {
    port.postMessage({ id: request.id, result: await runTranscriptRequest(request, (runtime) => getHarness(runtime) as unknown as TranscriptHarness) });
  } catch (err) {
    port.postMessage({ id: request.id, error: (err as Error).message, code: (err as NodeJS.ErrnoException).code });
  }
}

// Reads the transcripts of the sessions the main thread asks for (transcript-reads.ts), each by its id, and sends back
// only the part asked for. The reads go on side by side: a long one does not hold up a short one.
port.on('message', (request: TranscriptRequest & { id: number }) => { void answer(request); });
