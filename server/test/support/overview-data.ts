// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview of a made-up project: a layout and the answers of its sources.
import type { OverviewLayoutDto } from '@axiboard/shared/remote/dto-overview';

export const items = (...ids: string[]) => ids.map((id, at) => ({ id, x: 0, y: at * 6, w: 6, h: 6 }));

export function layout(ids: string[], over: Partial<OverviewLayoutDto> = {}): OverviewLayoutDto {
  const saved = { layout: { version: 1 as const, items: items(...ids) }, revision: 3 };
  return { ...saved, own: true, common: { layout: { version: 1, items: items('note') }, revision: 1 }, ...over };
}

const ready = (value: unknown) => ({ state: 'ready', value, readAt: Date.now() });

const VALUES: Record<string, unknown> = {
  plan: {
    store: 'db',
    todos: [
      { id: 't1', text: 'First todo', done: false },
      { id: 't2', text: 'Second todo', done: false },
    ],
    plan: { phases: [] },
    closers: {},
    weeks: [],
    since: null,
  },
  tasks: { tasks: [], unread: [{ folder: '/p', message: 'bad file' }] },
};

export const source = (_projectId: string, name: string): unknown => (name in VALUES ? ready(VALUES[name]) : { state: 'missing', text: `No ${name} here` });
