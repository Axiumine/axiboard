// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which paths of a repository are tests: the notice of a merge counts them (engine-notices.ts), and a change that removes
// one goes to a person (escalation.ts).

/** The extensions of files of code: a document, an image or a data file under a folder of tests is not a test. */
const CODE_EXTENSIONS: ReadonlySet<string> = new Set(
  'js jsx mjs cjs ts tsx mts cts py go rs java kt kts swift rb php cs c cc cpp h hpp scala ex exs dart vue svelte lua sh'.split(' '),
);

/** Whether the path is a file of code. */
function isCode(path: string): boolean {
  return CODE_EXTENSIONS.has(path.slice(path.lastIndexOf('.') + 1).toLowerCase());
}

/** What makes a file of code a test: in a `test`, `tests`, `__tests__`, `spec`, `specs` or `e2e` folder (or one that starts like `tests-e2e`, or ends in `.Tests`); named like `a.test.ts`, `a.tests.js`, `a.spec.ts`, `a_test.go`, `a_tests.go`, `a_spec.rb`, `test_a.py`, `a-test.js`, `a-spec.js`; named `test` or `tests` (`tests.py`, `test.js`); or ending in `Test`, `Tests` or `Spec` (`FooTest.java`). */
const TEST_PATTERNS: readonly RegExp[] = [
  /(^|\/)(?:__tests__|tests?|specs?|e2e)\//i,
  /(^|\/)(?:tests?|specs?|e2e)[-_.][^/]*\//i,
  /(^|\/)[^/]*\.tests?\//i,
  /\.(?:tests?|spec)\.[^/]+$/i,
  /(^|\/)test_[^/]*$/,
  /(^|\/)tests?\.[^/.]+$/i,
  /[-_](?:tests?|spec)\.[^/]+$/i,
  /[a-z0-9](?:Tests?|Spec)\.[A-Za-z]+$/,
];

/** Whether the path is a file of tests. */
const isTestFile = (path: string): boolean => isCode(path) && TEST_PATTERNS.some((pattern) => pattern.test(path));

export { isTestFile };
