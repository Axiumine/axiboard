// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources.ts — what of Axiboard can be shown as a table: read where it is, never copied. Their ids begin with "axiboard:",
// which no table of the user can have.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

const SOURCE_IDS = ['axiboard:plan', 'axiboard:todos', 'axiboard:schedules', 'axiboard:sessions', 'axiboard:pulls', 'axiboard:jobs'] as const;
type SourceId = (typeof SOURCE_IDS)[number];

const SOURCE_NAMES: Readonly<Record<SourceId, string>> = {
  'axiboard:plan': 'Plan',
  'axiboard:todos': 'Todos',
  'axiboard:schedules': 'Scheduled tasks',
  'axiboard:sessions': 'Sessions',
  'axiboard:pulls': 'Issues and pull requests',
  'axiboard:jobs': 'Factory jobs',
};

const isSourceId = (id: unknown): id is SourceId => SOURCE_IDS.some((known) => known === id);
/** The plan and the todos can be changed from their views; the others are only read. */
const isWritableSource = (id: string): boolean => id === 'axiboard:plan' || id === 'axiboard:todos';

export type { SourceId };
export { SOURCE_IDS, SOURCE_NAMES, isSourceId, isWritableSource };
