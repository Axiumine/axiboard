// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-plan.ts — what the widgets of the Plan and Todos tabs read: the plan with who closed what is done and the weeks
// to count it by, and the sessions that were started from an item.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { ProjectPlan } from '../remote/dto';

/** Who closed something: the session, which can be opened while it is there, or an app that has none. */
type PlanCloser = { name: string; hasSession: boolean };

/** A week by its Monday where the computer is: when it begins, and that day in the month. */
type PlanWeek = { at: number; day: number; month: string };

type PlanSource = ProjectPlan & {
  /** By the `doneBy` of what is done; the user has none. */
  closers: Partial<Record<string, PlanCloser>>;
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
  /** What it was started from, by the text it has now; null when that is gone. */
  item: string | null;
  startedAt: number;
};

/** The sessions started from an item or a phase of the plan, each once; `total` counts the older ones that are not listed. */
type PlanSessionsSource = { sessions: PlanSession[]; total: number };

export type { PlanCloser, PlanSession, PlanSessionsSource, PlanSessionState, PlanSource, PlanWeek };
