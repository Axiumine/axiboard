// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Main → client events. The desktop window is one destination; another client
// (a remote-access connection) adds its own with addSink. Modules call emit()
// instead of sending to the window themselves, so every client receives the
// same events.

import { fieldsOf } from '../common/unknown-values';

type Sink = (channel: string, args: unknown[]) => void;

const sinks = new Set<Sink>();

/** Add a destination: sink(channel, args). Returns a function that removes it. */
function addSink(sink: Sink): () => boolean {
  sinks.add(sink);
  return () => sinks.delete(sink);
}

/** Send an event to every destination. A destination that throws does not stop the others. */
function emit(channel: string, ...args: unknown[]): void {
  for (const sink of sinks) {
    // nosemgrep: ajinabraham.njsscan.generic.error_disclosure.generic_error_disclosure -- written to the main process's own console, and sent to no window or phone
    try {
      sink(channel, args);
    } catch (err) {
      console.error(`[broadcast] ${channel}: ${String(fieldsOf(err).message || err)}`);
    }
  }
}

export { addSink, emit };
export type { Sink };
