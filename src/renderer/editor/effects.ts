// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A transaction's effects. CodeMirror types their values `any`: read as `unknown`, `effect.is(type)` gives each its own.
import type { StateEffect } from '@codemirror/state';

function effectsOf({ effects }: { effects: readonly StateEffect<unknown>[] }): readonly StateEffect<unknown>[] {
  return effects;
}

export { effectsOf };
