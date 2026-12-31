// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What belongs to the tests of a repository: the test files, and what they are fed (a helper or a fixture in a folder
// of tests, whatever its extension).
import { isTestFile } from '../factory/test-files';

const TEST_FOLDER = /(^|\/)(?:__tests__|__snapshots__|tests?|specs?|e2e|fixtures|testdata)\//i;

export const isTestMaterial = (path: string): boolean => isTestFile(path) || TEST_FOLDER.test(path);
