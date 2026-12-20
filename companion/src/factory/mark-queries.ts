// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';

import { useFactoryState } from '@/factory/queries';
import { marksOf, type FactoryMarks } from './mark-model';

// What the rows of other tabs (the plan, the todos, the issues, a pull request, the Overview and the tab bar) read of the factory:
// the same query as the Factory tab's (['factory', projectId]), so they ask the computer for nothing of their own.

/** The project's factory as a row reads it, or null while it is not read or the computer is older than the marks. */
export function useFactoryMarks(projectId: string): FactoryMarks | null {
  const { data } = useFactoryState(projectId);
  return useMemo(() => marksOf(data), [data]);
}
