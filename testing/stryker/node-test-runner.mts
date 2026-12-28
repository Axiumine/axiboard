// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Stryker test runner for the node:test suite. Stryker has none, and its command runner would run the whole suite
// for every mutant. Here a test is a file: it runs unchanged, in a process of its own (node-test-process.mts), with
// the active mutant in __STRYKER_ACTIVE_MUTANT__; the dry run says which mutants each file reaches, and a mutant runs
// only those files, until one fails.
//
// Stryker loads this file itself (`plugins` in stryker.shared.config.mjs), under Node's type stripping.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { StrykerOptions } from '@stryker-mutator/api/core';
import { commonTokens, declareClassPlugin, PluginKind, tokens } from '@stryker-mutator/api/plugin';
import { DryRunStatus, MutantRunStatus, TestStatus, type DryRunOptions, type DryRunResult, type MutantRunOptions, type MutantRunResult, type TestResult, type TestRunner, type TestRunnerCapabilities } from '@stryker-mutator/api/test-runner';
import { addCounts, isRecord, prepare, runFile, sweep, type Counts, type FileResult, type Place } from './node-test-process.mts';

/** Files of the dry run side by side. Mutant runs are one file at a time: Stryker runs many runners side by side. */
const DRY_RUN_AT_ONCE = Math.max(1, Math.min(8, availableParallelism() - 1));
/** The longest one file may take in the dry run. */
const FILE_LIMIT_MS = 600_000;
/** Written by the dry run in the tree under test, which every runner shares: how long each file took. */
const DURATIONS = '.node-test-durations.json';

const isString = (value: unknown): value is string => typeof value === 'string';

/** `nodeTest.testFiles` of the configuration. */
function testFilesOf(options: StrykerOptions): readonly string[] {
  const settings: unknown = Reflect.get(options, 'nodeTest');
  const files = isRecord(settings) ? settings['testFiles'] : undefined;
  const names: unknown[] = isRecord(files) ? Object.values(files) : [];
  if (names.length === 0 || !names.every(isString)) throw new Error('nodeTest.testFiles: the list of the test files to run is missing');
  return names;
}

function testResult(result: FileResult): TestResult {
  const test = { id: result.file, name: result.file, fileName: result.file, timeSpentMs: result.ms };
  if (result.passed && !result.timedOut) return { ...test, status: TestStatus.Success };
  return { ...test, status: TestStatus.Failed, failureMessage: result.timedOut ? `timed out\n${result.output}` : result.output };
}

/** What the files run for one mutant say of it: the ones that failed, and the one that ran out of time, if any. */
interface Verdict {
  readonly ran: number;
  readonly failed: readonly FileResult[];
  readonly stuck?: FileResult;
}

function mutantResult({ ran, failed, stuck }: Verdict, duration: number): MutantRunResult {
  if (stuck) return { status: MutantRunStatus.Timeout, reason: `${stuck.file}: ${stuck.hitLimit ? 'hit limit reached' : 'timed out'}`, duration };
  const first = failed.at(0);
  if (!first) return { status: MutantRunStatus.Survived, nrOfTests: ran, duration };
  return { status: MutantRunStatus.Killed, killedBy: failed.map((r) => r.file), failureMessage: first.output, nrOfTests: ran, duration };
}

export class NodeTestRunner implements TestRunner {
  static readonly inject = tokens(commonTokens.options);

  private readonly files: readonly string[];
  private readonly place: Place;

  constructor(options: StrykerOptions) {
    this.files = testFilesOf(options);
    // Stryker starts a runner in the copy of the project whose code is mutated.
    this.place = { root: process.cwd(), tmp: mkdtempSync(join(tmpdir(), 'ax-m-')) };
  }

  capabilities(): TestRunnerCapabilities {
    // Every run is a new process.
    return { reloadEnvironment: true };
  }

  init(): Promise<void> {
    prepare(this.place);
    // The classic copies of the shared modules some tests run, made from the mutated sources.
    const classic = join(this.place.root, 'testing', 'build-classic.mjs');
    if (existsSync(classic)) execFileSync(process.execPath, [classic], { cwd: this.place.root });
    return Promise.resolve();
  }

  async dryRun(options: DryRunOptions): Promise<DryRunResult> {
    const results = await this.runAll(Math.min(options.timeout, FILE_LIMIT_MS));
    sweep(this.place);
    writeFileSync(join(this.place.root, DURATIONS), JSON.stringify(Object.fromEntries(results.map((r) => [r.file, r.ms]))));
    return {
      status: DryRunStatus.Complete,
      tests: results.map(testResult),
      mutantCoverage: { static: {}, perTest: Object.fromEntries(results.map((r) => [r.file, r.covered])) },
    };
  }

  async mutantRun(options: MutantRunOptions): Promise<MutantRunResult> {
    const started = Date.now();
    const verdict = await this.judge(options, started + options.timeout);
    return mutantResult(verdict, Date.now() - started);
  }

  dispose(): Promise<void> {
    rmSync(this.place.tmp, { recursive: true, force: true });
    return Promise.resolve();
  }

  private async runAll(timeout: number): Promise<FileResult[]> {
    const left = [...this.files];
    const results: FileResult[] = [];
    const next = async (): Promise<void> => {
      for (let file = left.shift(); file !== undefined; file = left.shift()) results.push(await runFile(this.place, { file, timeout, hitLimit: undefined }));
    };
    await Promise.all(Array.from({ length: DRY_RUN_AT_ONCE }, next));
    return results.sort((a, b) => a.file.localeCompare(b.file));
  }

  private async judge({ activeMutant, testFilter, hitLimit, disableBail }: MutantRunOptions, deadline: number): Promise<Verdict> {
    const failed: FileResult[] = [];
    let ran = 0;
    for (const file of this.inOrder(testFilter ?? this.files, activeMutant.fileName)) {
      const result = await runFile(this.place, { file, mutant: activeMutant.id, hitLimit, timeout: Math.max(1, deadline - Date.now()) });
      sweep(this.place);
      ran++;
      if (result.hitLimit || result.timedOut) return { ran, failed, stuck: result };
      if (result.passed) continue;
      failed.push(result);
      if (!disableBail) break;
    }
    return { ran, failed };
  }

  /** The files named after the mutated module first, then the quickest: a mutant is most often killed by them. */
  private inOrder(files: readonly string[], mutated: string): string[] {
    const name = basename(mutated).replace(/\.[cm]?[jt]sx?$/, '');
    const took = this.durations();
    const rank = (file: string): number => (basename(file).includes(name) ? 0 : 1);
    return [...files].sort((a, b) => rank(a) - rank(b) || (took[a] ?? 0) - (took[b] ?? 0));
  }

  private durations(): Counts {
    const file = join(this.place.root, DURATIONS);
    const took: Counts = {};
    if (existsSync(file)) addCounts(took, JSON.parse(readFileSync(file, 'utf8')));
    return took;
  }
}

export const strykerPlugins = [declareClassPlugin(PluginKind.TestRunner, 'node-test', NodeTestRunner)];

export const strykerValidationSchema = {
  properties: {
    nodeTest: { type: 'object', additionalProperties: false, properties: { testFiles: { type: 'array', items: { type: 'string' } } } },
  },
};
