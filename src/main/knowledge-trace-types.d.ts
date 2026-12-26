// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The runtime traces knowledge.ts takes and cleans before CBM reads them.

/** One trace as given: a path of names, or a caller and a callee. */
interface RawTrace {
  count?: unknown;
  path?: unknown[];
  caller?: unknown;
  callee?: unknown;
}
export type TraceInput = RawTrace | null | undefined;

interface TracesObject {
  traces?: TraceInput[];
  label?: unknown;
}
export type TracesInput = TraceInput[] | TracesObject | null | undefined;

export interface TraceItem {
  path?: string[];
  caller?: string;
  callee?: string;
  count: number;
}

export interface ParsedTraces {
  traces: TraceItem[];
  label: string | null;
  skipped: number;
}

export interface IngestOpts extends Partial<{ traces: TracesInput }> {
  label?: unknown;
}
