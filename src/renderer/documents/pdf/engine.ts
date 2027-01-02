// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The PDF engine (EmbedPDF's PDFium, Apache-2.0) in this page. It has no network: its WebAssembly travels in the bundle and
// its worker is started from a string of it.
import { createLocalEngineWithWorker } from '@embedpdf/engine';
import type { DocumentHandle } from '@embedpdf/engine';
import workerSource from '@embedpdf/engine/worker-source';
// eslint-disable-next-line sonarjs/no-internal-api-use -- the package exports no path to its .wasm, which this page carries inside its bundle
import wasm from '../../../../node_modules/@embedpdf/engine-runtime-wasm32/lib/embedpdf.wasm';

let engine: ReturnType<typeof createLocalEngineWithWorker> | undefined;

/** Open the bytes; edits to it are signed `author`. */
export async function openPdf(bytes: Uint8Array, author: string): Promise<DocumentHandle> {
  engine ??= createLocalEngineWithWorker({
    worker: () => new Worker(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))),
    wasmBinary: wasm,
  });
  return engine.open({ kind: 'bytes', bytes: bytes.slice() }, { identity: { userId: author, displayName: author } });
}
