// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the builds of the documents' pages put in their bundles: an editor's sheets, and WebAssembly as bytes.
declare module '*.css';
declare module '*.wasm' {
  const bytes: Uint8Array;
  export default bytes;
}
