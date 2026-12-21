// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the search of the tab asks for, and how a signal or a row of the tables becomes such a question.
import type { ActivitySearch, ActivitySignal } from '../../../../shared/src/activity-types';

export interface ActionFilter {
  text: string;
  tool: string;
  onlyErrors: boolean;
}

export const NO_FILTER: ActionFilter = { text: '', tool: '', onlyErrors: false };

/** The question for the engine: the filter, within a period and a session when they are given. */
export function searchOf({ text, tool, onlyErrors }: ActionFilter, scope: { since?: string; sessionId?: string } = {}): ActivitySearch {
  const asked = text.trim();
  return { ...(asked ? { text: asked } : {}), ...(tool ? { tool } : {}), ...(onlyErrors ? { state: 'error' as const } : {}), ...scope };
}

/** Whether the filter asks for anything. */
export const isFiltering = ({ text, tool, onlyErrors }: ActionFilter): boolean => text.trim() !== '' || tool !== '' || onlyErrors;

/**
 * The actions a signal is about, as the search can ask for them: the engine looks for text in the target and the tool, so a
 * command or a file is found by its words, a tool by its name. It is the same count as the signal's to the extent the words are not
 * found in other actions too.
 */
export function filterOfSignal({ kind, subject }: ActivitySignal): ActionFilter {
  switch (kind) {
    case 'repeated-command':
    case 'throwaway-script': return { ...NO_FILTER, text: subject };
    case 'retried': return { ...NO_FILTER, text: subject, onlyErrors: true };
    case 'failing-tool': return { ...NO_FILTER, tool: subject, onlyErrors: true };
    case 'reread-file': return { ...NO_FILTER, text: subject, tool: 'Read' };
  }
}
