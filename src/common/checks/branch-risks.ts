// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed that a person should look at: the rules of the software factory (factory/escalation.ts and its
// protected paths), each with the files that set it off.
import type { BranchChange, BranchRisk } from '../ipc/agents-checks-api';
import { mandatoryEscalations, pathsOf, protectedChanges } from '../factory/escalation';
import { builtInProtectedPaths } from '../factory/protected-paths';
import { isTestFile } from '../factory/test-files';

/** What was read of the change besides the names of its files. */
export interface BranchFacts {
  /** The package.json files whose dependencies, scripts or version changed. */
  dependencies: string[];
  scripts: string[];
  version: string[];
  /** The files whose permissions changed. */
  modes: string[];
}

const NO_FACTS = { dependencies: false, scripts: false };

/** The test files that are gone: deleted, or renamed to something that is no test. */
export function removedTestsOf(changes: readonly BranchChange[]): string[] {
  return changes.flatMap(({ status, path, from }) => {
    if (status === 'D' && isTestFile(path)) return [path];
    return status === 'R' && from !== undefined && isTestFile(from) && !isTestFile(path) ? [from] : [];
  });
}

/** The reasons of the factory, each with its files. */
function escalated(changes: readonly BranchChange[], facts: BranchFacts): BranchRisk[] {
  const flags = { dependencies: facts.dependencies.length > 0, scripts: false, version: facts.version.length > 0 };
  const filesOf = new Map<string, string[]>();
  for (const change of changes) {
    for (const reason of mandatoryEscalations([change], NO_FACTS, { askOnTestRemoval: false })) filesOf.set(reason, [...(filesOf.get(reason) ?? []), change.path]);
  }
  return mandatoryEscalations(changes, flags, { askOnTestRemoval: false }).map((text) => {
    const own = filesOf.get(text) ?? [];
    if (own.length) return { text, files: own };
    return { text, files: text.startsWith('The version') ? facts.version : facts.dependencies };
  });
}

const risk = (text: string, files: string[]): BranchRisk[] => (files.length ? [{ text, files }] : []);

export function branchRisks(changes: readonly BranchChange[], facts: BranchFacts): BranchRisk[] {
  const found = escalated(changes, facts);
  const named = new Set(found.flatMap(({ files }) => files));
  const removedTests = removedTestsOf(changes);
  const checked = protectedChanges(changes, builtInProtectedPaths()).filter((path) => !named.has(path));
  const inChecked = new Set(checked);
  const deleted = changes.filter((change) => change.status === 'D' && !pathsOf(change).some((path) => removedTests.includes(path) || inChecked.has(path))).map(({ path }) => path);
  return [...found, ...risk('Files that configure the checks changed.', checked), ...risk('The scripts of package.json changed.', facts.scripts), ...risk('Test files were removed.', removedTests), ...risk('Files were deleted.', deleted), ...risk('The permissions of files changed.', facts.modes)];
}
