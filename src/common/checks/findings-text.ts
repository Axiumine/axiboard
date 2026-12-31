// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The findings of a branch as a person, or the session, reads them.
import type { BranchReport } from '../ipc/agents-checks-api';

/** How many things there are to look at. */
export const findingsCount = ({ risks, weakened }: Pick<BranchReport, 'risks' | 'weakened'>): number => risks.length + weakened.length;

/** The message for the session about the tests that got weaker; '' when none did. */
export function findingsText({ weakened, removedTests }: Pick<BranchReport, 'weakened' | 'removedTests'>): string {
  const lines = [...weakened.map(({ file, what }) => `In ${file} you ${what}: restore them or explain.`), ...removedTests.map((file) => `You deleted the test file ${file}: restore it or explain.`)];
  return lines.join('\n');
}
