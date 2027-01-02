// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// reading.ts — what the widgets read, kept by what is read: two cards of one file show the same, and it is read once. While
// a card shows it, it is read again when the file changes and when the board does (an agent's rewrite changes no card).
import type { WidgetData } from '../../../../../shared/src/workboard/widgets/widget';
import { same } from '../../../../../shared/src/workboard/same';
import type { OpenTarget, WorkboardHost } from '../host';

export type ReadState = { state: 'loading' } | { state: 'ready'; value: unknown } | { state: 'missing' } | { state: 'error'; error: string };

export interface Asked {
  host: WorkboardHost;
  projectId: string;
  widget: string;
  data: WidgetData;
}

export function targetOf(data: WidgetData): OpenTarget | null {
  const { path, root } = data;
  return typeof path === 'string' ? { path, ...(typeof root === 'string' && { root }) } : null;
}

function stateOf(answer: Awaited<ReturnType<WorkboardHost['widget']>>): ReadState {
  if (!answer.ok) return { state: 'error', error: answer.error };
  const value = answer.value as { missing?: boolean; error?: string } | undefined;
  if (value?.missing) return { state: 'missing' };
  return value?.error ? { state: 'error', error: value.error } : { state: 'ready', value };
}

export class Reading {
  #state: ReadState = { state: 'loading' };
  #stops: (() => void)[] = [];
  readonly #listeners = new Set<() => void>();
  readonly #asked: Asked;

  constructor(asked: Asked) {
    this.#asked = asked;
  }

  snapshot = (): ReadState => this.#state;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    if (this.#listeners.size === 1) this.#follow();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size > 0) return;
      for (const stop of this.#stops) stop();
      this.#stops = [];
    };
  };

  reload = (): void => {
    const { host, projectId, widget, data } = this.#asked;
    void host
      .widget(projectId, { widget, do: 'read', data })
      .then(stateOf, (cause: unknown): ReadState => ({ state: 'error', error: cause instanceof Error ? cause.message : String(cause) }))
      .then((next) => {
        if (same(this.#state, next)) return;
        this.#state = next;
        for (const listener of this.#listeners) listener();
      });
  };

  #follow(): void {
    const { host, projectId, data } = this.#asked;
    const target = targetOf(data);
    this.#stops = [host.subscribe((change) => (change.projectId === projectId && change.boardId !== null ? this.reload() : undefined)), ...(target ? [host.watch(projectId, target, this.reload)] : [])];
    this.reload();
  }
}

const readings = new Map<string, Reading>();

export function readingOf(asked: Asked): Reading {
  const key = JSON.stringify([asked.projectId, asked.widget, asked.data]);
  let reading = readings.get(key);
  if (!reading) {
    reading = new Reading(asked);
    readings.set(key, reading);
  }
  return reading;
}
