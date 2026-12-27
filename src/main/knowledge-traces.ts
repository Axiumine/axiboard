// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The runtime traces the Node Knowledge tab gives a folder's graph (knowledge.ts): observed call paths, cleaned
// before CBM reads them.

import fs from 'node:fs';
import { fieldsIn, isList, isObject, isWhole } from '../common/unknown-values';
import { deps } from './knowledge-state';
import { changed, requireFolder } from './knowledge-folders';
import { knownName } from './knowledge-names';
import { textOf } from './knowledge-text';
import type { IngestOpts, ParsedTraces, TraceInput, TraceItem, TracesInput } from './knowledge-trace-types';

const TRACES_FILE_MAX_BYTES = 20 * 1024 * 1024;
const TRACES_MAX = 10000;
const TRACE_PATH_MAX = 256;

function cleanTrace(item: TraceInput): TraceItem | null {
  if (!isObject(item)) return null;
  const count = isWhole(item.count) && item.count > 0 ? item.count : 1;
  if (isList(item.path)) {
    const hops = item.path.filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => s.trim().slice(0, 500));
    if (hops.length < 2) return null;
    return { path: hops.slice(0, TRACE_PATH_MAX), count };
  }
  if (typeof item.caller === 'string' && typeof item.callee === 'string' && item.caller.trim() && item.callee.trim()) {
    return { caller: item.caller.trim().slice(0, 500), callee: item.callee.trim().slice(0, 500), count };
  }
  return null;
}

/** Traces as data: an array of them, or { traces, label }. */
export function parseTraces(data: TracesInput): ParsedTraces {
  const asObject = Array.isArray(data) ? null : data;
  const held = Array.isArray(asObject?.traces) ? asObject.traces : null;
  const list = Array.isArray(data) ? data : held;
  if (!list) throw new Error('No traces: expected an array, or an object with "traces"');
  const traces = list.map(cleanTrace).filter((trace): trace is TraceItem => trace !== null);
  if (!traces.length) throw new Error('None of the traces has a path of two names or a caller and a callee');
  if (traces.length > TRACES_MAX) throw new Error(`At most ${TRACES_MAX} traces at a time`);
  return { traces, label: typeof asObject?.label === 'string' ? asObject.label : null, skipped: list.length - traces.length };
}

/** Traces from a JSON file the user picked in the app's own open dialog (never a path from the renderer or a phone). */
function readTracesFile(filePath: string): ParsedTraces {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error('Pick a JSON file');
  if (stat.size > TRACES_FILE_MAX_BYTES) throw new Error('The traces file is larger than 20 MB');
  let data: TracesInput;
  try {
    data = JSON.parse(fs.readFileSync(filePath, 'utf8')) as TracesInput;
  } catch {
    throw new Error('The traces file is not JSON');
  }
  return parseTraces(data);
}

async function sendTraces(projectId: string, folderPath: string, parsed: ParsedTraces, label: unknown) {
  const name = knownName(projectId, folderPath);
  const finalLabel =
    textOf(label || parsed.label || 'unlabeled')
      .trim()
      .slice(0, 100) || 'unlabeled';
  const result = await deps.client.call('ingest_traces', { project: name, traces: parsed.traces, label: finalLabel });
  changed(projectId, folderPath, 'traces');
  return { ok: true, label: finalLabel, sent: parsed.traces.length, skipped: parsed.skipped, result };
}

/** Record observed call paths (a profiler, OpenTelemetry spans turned into caller → callee). */
export async function ingestTraces(projectId: string, folderPath: string, opts: IngestOpts = {}) {
  requireFolder(projectId, folderPath);
  const o: IngestOpts = fieldsIn(opts);
  return sendTraces(projectId, folderPath, parseTraces(o.traces), o.label);
}

/** The same from a file: main.js calls it with the path its open dialog returned. */
export async function ingestTracesFile(projectId: string, folderPath: string, filePath: string, label?: unknown) {
  requireFolder(projectId, folderPath);
  knownName(projectId, folderPath);
  return sendTraces(projectId, folderPath, readTracesFile(filePath), label);
}
