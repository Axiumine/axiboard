// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the search of the tab asks for, and how a signal or a row of the tables becomes such a question.
import type { ActivitySearch, ActivitySignal } from '../../../../shared/src/activity-types';

export interface ActionFilter {
  text: string;
  tool: string;
  onlyErrors: boolean;
  /** A search's `agentType`; empty for everyone. */
  agent: string;
  /** Only the actions a signal was counted from. */
  signal: ActivitySearch['signal'] | null;
}

export const NO_FILTER: ActionFilter = { text: '', tool: '', onlyErrors: false, agent: '', signal: null };

/** The question for the engine: the filter, within a period and a session when they are given. */
export function searchOf({ text, tool, onlyErrors, agent, signal }: ActionFilter, scope: { since?: string; sessionId?: string } = {}): ActivitySearch {
  const asked = text.trim();
  return { ...(asked ? { text: asked } : {}), ...(tool ? { tool } : {}), ...(onlyErrors ? { state: 'error' as const } : {}), ...(agent ? { agentType: agent } : {}), ...(signal ? { signal } : {}), ...scope };
}

/** Whether the filter asks for anything. */
export const isFiltering = ({ text, tool, onlyErrors, agent, signal }: ActionFilter): boolean => text.trim() !== '' || tool !== '' || onlyErrors || agent !== '' || !!signal;

/** The actions a signal was counted from, and no other that has its words. */
export const filterOfSignal = ({ kind, subject }: Pick<ActivitySignal, 'kind' | 'subject'>): ActionFilter => ({ ...NO_FILTER, signal: { kind, subject } });
