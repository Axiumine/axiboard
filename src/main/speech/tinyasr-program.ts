// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the program that runs TinyASR's models is: one WebAssembly file, the same for every system, compiled from
// TinyASR's own source (scripts/after-pack-tinyasr.js). A packed app carries it; beside the sources it is there once
// `npm run tinyasr` made it.
import path from 'node:path';

/** The commit of TinyASR (github.com/dkaraush/tinyasr) the app is written for: scripts/after-pack-tinyasr.js compiles this one. */
export const TINYASR_REV = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';

const PROGRAM = 'tinyasr.wasm';

interface Host {
  resourcesPath: string | undefined;
  /** Where it is compiled beside the sources. */
  compiled: string;
  exists: (file: string) => boolean;
}

/** The program, or null where there is none: TinyASR is then not among the engines. */
export function tinyAsrProgram({ resourcesPath, compiled, exists }: Host): string | null {
  const packed = resourcesPath ? [path.join(resourcesPath, 'bin', PROGRAM)] : [];
  return [...packed, compiled].find((file) => exists(file)) ?? null;
}
