// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

import { onComputerChange, onDesktopEvent } from '@/store/connection';

// The sessions that still write plan-tracker.md or todos.md after their project's plan moved into the computer's database.
// The computer names each once, so they are kept here from the start of the app until the user dismisses them.

export type PlanWriter = { file: string; sessionId: string | null };

type State = { byProject: Readonly<Record<string, readonly PlanWriter[]>>; dismiss: (projectId: string) => void };

const NONE: readonly PlanWriter[] = [];

export const usePlanWriters = create<State>((set) => ({
  byProject: {},
  dismiss: (projectId) => set(({ byProject }) => ({ byProject: { ...byProject, [projectId]: NONE } })),
}));

export const writersOf = (projectId: string) => (state: State) => state.byProject[projectId] ?? NONE;

onDesktopEvent((event, args) => {
  if (event !== 'project-plan-straggler') return;
  const [projectId, info] = args as [string, { file?: string; sessionId?: string | null } | null];
  const writer = { file: info?.file ?? 'a plan file', sessionId: info?.sessionId ?? null };
  const { byProject } = usePlanWriters.getState();
  const known = byProject[projectId] ?? NONE;
  if (known.some(({ file, sessionId }) => file === writer.file && sessionId === writer.sessionId)) return;
  usePlanWriters.setState({ byProject: { ...byProject, [projectId]: [...known, writer] } });
});

onComputerChange(() => usePlanWriters.setState({ byProject: {} }));
