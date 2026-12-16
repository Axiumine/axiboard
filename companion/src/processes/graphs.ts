// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code graphs of the Task Manager: what the computer answers
// (get-graph-usage), said in a phone's words. How they are grouped, and what a
// delete asks, is shared with the desktop (@axiboard/shared/graph-groups).

import type { Graph, GraphUsage } from '@axiboard/shared/graph-groups';

/** Why there are no graphs to show. */
export function noGraphsText(usage: GraphUsage | null): string {
  if (usage?.graphs) return 'There are no code graphs on the computer.';
  if (usage?.error?.code === 'cbm-missing') return 'codebase-memory-mcp is not installed on the computer, so there are no code graphs.';
  if (usage?.error) return `Could not read the code graphs: ${usage.error.message}`;
  return 'Measuring the code graphs…';
}

/** The graphs nothing uses any more: their folder is gone. */
export const freeable = (graphs: readonly Graph[]): Graph[] => graphs.filter((graph) => graph.state === 'gone');
