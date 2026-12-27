// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A call of a preload method by its name, for the run and job pages (actApi of the legacy view): the answer is told by
// what it holds, and what main did not give is `{ error }`.
import { askMain } from '../api-call';

/** An answer of main: what was asked for, or why there is none. */
export type Answer<T> = (T & { ok: true; error?: string; code?: string }) | (Partial<T> & { ok?: false; error?: string; code?: string });

/** Call a preload method; a missing one or a throw comes back as { error } (actApi). */
export function actApi<T>(name: string, ...args: unknown[]): Promise<Answer<T>>;
export function actApi(name: string, ...args: unknown[]): Promise<unknown> {
  return askMain(name, args, (err) => (err instanceof Error ? err.message : String(err)));
}
