// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { openLearn } from '@/agents/routes';
import type { SheetOption } from '@/components/Sheet';
import { useCapability } from '@/store/connection';

type LessonsPhase = { id?: string; title: string; done?: boolean; archivedAt?: string | null };

/** The rows of a phase's menu that draw its lessons: of a phase that is done or archived. */
export function useLessonsOptions(projectId: string): (phase: LessonsPhase) => SheetOption[] {
  const supported = useCapability('prepare-agent-learn');
  return ({ id, title, done, archivedAt }) => {
    if (!supported || !id || !(done || archivedAt)) return [];
    return [{ label: 'Draw the lessons…', onPress: () => openLearn({ mode: 'lessons', projectId, phaseId: id, text: { phaseTitle: title } }) }];
  };
}
