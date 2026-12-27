// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { parentPort } from 'worker_threads';
import type { SessionHarness, TranscriptRequest } from '../main/transcript-ops';
import { runTranscriptRequest } from '../main/transcript-ops';
import { fieldsOf, messageOf } from '../common/unknown-values';
// The harnesses are a CommonJS module (main.ts and the other workers require it): its exports are typed here by hand.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the module has no ES exports to import
const { getHarness } = require('../main/harnesses') as { getHarness: (harnessId?: string) => SessionHarness };

if (!parentPort) throw new Error('read-conversation must run in a worker thread');
const port = parentPort;

/** One read: the answer goes back with the id of the request, or the reason it failed. */
async function answer(request: TranscriptRequest & { id: number }): Promise<void> {
  try {
    port.postMessage({ id: request.id, result: await runTranscriptRequest(request, (runtime) => getHarness(runtime)) });
  } catch (err) {
    port.postMessage({ id: request.id, error: messageOf(err), code: fieldsOf(err).code });
  }
}

// Reads the transcripts of the sessions the main thread asks for (transcript-reads.ts), each by its id, and sends back
// only the part asked for. The reads go on side by side: a long one does not hold up a short one.
port.on('message', (request: TranscriptRequest & { id: number }) => {
  void answer(request);
});
