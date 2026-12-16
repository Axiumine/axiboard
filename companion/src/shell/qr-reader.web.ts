// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { prepareZXingModule } from 'barcode-detector';

let prepared = false;

/**
 * On a computer expo-camera reads the code with a WebAssembly module that it
 * would fetch from a CDN: the app brings its own (desktop/scripts/build.mjs).
 */
export function prepareQrReader() {
  if (prepared) return;
  prepared = true;
  prepareZXingModule({ overrides: { locateFile: (file: string, prefix: string) => (file.endsWith('.wasm') ? `/${file}` : prefix + file) } });
}
