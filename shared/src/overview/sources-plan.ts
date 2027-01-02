// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-plan.ts — what the widgets of the Plan and Todos tabs read: the plan with who closed what is done and the weeks
// to count it by, and the sessions that were started from an item.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { ProjectPlan } from '../remote/dto';

/** A week by its Monday where the computer is: when it begins, and that day in the month. */
type PlanWeek = { at: number; day: number; month: string };

type PlanSource = ProjectPlan & {
  /** The name of who closed a phase or an item, by its `doneBy`; the user has none. */
  closers: Partial<Record<string, string>>;
  /** The last weeks, this one and the next, which begins while the answer is on screen. */
  weeks: PlanWeek[];
  /** From when what is closed has its date, and that day in words; null for a plan that keeps none. */
  since: { at: number; day: string } | null;
};

/** `closed`: it has no terminal now. */
type PlanSessionState = 'working' | 'waiting' | 'open' | 'closed';

type PlanSession = {
  sessionId: string;
  /** Empty when it has no title. */
  title: string;
  state: PlanSessionState;
  /** Its turn is over and it waits for something else than the user. Beside `state`, which is 'open': a phone of before knows no other word. */
  isAwaiting?: true;
  /** What it was started from, by the text it has now; null when that is gone. */
  item: string | null;
  startedAt: number;
};

/** The sessions started from an item or a phase of the plan, each once; `total` counts the older ones that are not listed. */
type PlanSessionsSource = { sessions: PlanSession[]; total: number };

export type { PlanSession, PlanSessionsSource, PlanSessionState, PlanSource, PlanWeek };
