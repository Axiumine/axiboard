// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One call of a tool by who is no session: an app outside Axiboard, or the
// voice. Its arguments are checked against the tool's schema, and whatever goes
// wrong ends in a sentence for the caller, never in an error.

import type { CallOutcome } from '../session-control';
import { FAILED, Refusal } from '../session-control-messages';
import { readArguments } from '../session-control-tools';
import type { Tool } from '../tool-schema';

/** Takes the arguments readArguments checked against the tool's schema. */
export type RunTool = { run(args: object, signal?: AbortSignal): unknown }['run'];

export interface ToolCall {
  tool: Tool;
  args: unknown;
  run: RunTool;
}

/** `failed` is told of an error that is a bug. */
export async function runTool({ tool, args, run }: ToolCall, failed: (err: unknown) => void, signal?: AbortSignal): Promise<CallOutcome> {
  const checked = readArguments(tool, args);
  if ('error' in checked) return { ok: false, error: checked.error };
  try {
    return { ok: true, value: await run(checked.values, signal) };
  } catch (err) {
    if (err instanceof Refusal) return { ok: false, error: err.message };
    failed(err);
    return { ok: false, error: FAILED };
  }
}
