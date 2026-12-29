// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the interface starts the engine with. The engine is a bundle of its own, CommonJS as src/main is built, beside the
// interface's: dist/out/main/engine.js.
import { createRequire } from 'node:module';
import type { Engine } from '../link/link';

export interface EngineBundle {
  start: () => Promise<Engine>;
}

const loadBundle = (): EngineBundle => createRequire(import.meta.url)('../main/engine.js') as EngineBundle;

/** Rejects with what to tell the user when the engine cannot start, as when the desktop app has the data folder. */
export async function startEngine(load: () => EngineBundle = loadBundle): Promise<Engine> {
  return load().start();
}
