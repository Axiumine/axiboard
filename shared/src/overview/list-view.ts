// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// list-view.ts — what a widget changes of the list of the project's sessions when it opens it, for both apps: the list
// keeps what else was chosen for it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { NEXT_STEPS } from '../session-next-step';
import { defaults, type SessionView } from '../session-view-model';
import type { Action } from './types';

type OpenSessions = Extract<Action, { op: 'open-sessions' }>;

type ListPatch = {
  includeClosed?: true;
  filters: SessionView['filters'];
  group: { by?: 'next'; collapsed: string[] };
};

/**
 * No filter hides what was counted, nor does a folded next step. For one step the list is grouped by next step with the
 * other groups folded: the wanted one is in sight then, however many sessions there are before it. `collapsed` are the
 * groups that are folded already.
 */
function listPatch({ step, withClosed }: OpenSessions, collapsed: readonly string[]): ListPatch {
  const steps = NEXT_STEPS.map(([key]): string => key);
  const others = collapsed.filter((key) => !steps.includes(key));
  return {
    filters: defaults().filters,
    ...(withClosed && { includeClosed: true }),
    group: step ? { by: 'next', collapsed: [...others, ...steps.filter((key) => key !== step)] } : { collapsed: others },
  };
}

export { listPatch };
