// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What every Git Graph action works with: the runners of git that git-actions.ts hands over (it alone starts git),
// the options of a run and the params of an action.

import { narrowed } from '../common/narrow';
import { isRecord } from '../common/unknown-values';

/** The context the service hands every action: its abort signal and the progress sink of the network actions. */
export interface ActionContext {
  signal?: AbortSignal;
  onProgress?: (line: string) => void;
}

export interface ActionDefinition {
  /** A method, so that an action may name the params it reads: the dispatcher hands over whatever it was sent. */
  run(dir: string, params: unknown, ctx?: ActionContext | null): Promise<unknown>;
}

export type GitCommandOptions = Partial<{ cwd: string | undefined; signal: AbortSignal | undefined }>;

export type GitSpawnOptions = GitCommandOptions & Partial<{ onProgress: ((line: string) => void) | undefined }>;

/** An error out of git: its stderr, and for `branch -d` whether the branch was not fully merged. */
/** What git rejected with, to read its words from. */
export const failureOf = (err: unknown): Record<string, unknown> => narrowed(err, isRecord, 'a git failure');
export const stderrOf = (err: unknown): unknown => failureOf(err).stderr || '';

export interface Runners {
  execGit(args: string[], options?: GitCommandOptions): Promise<string>;
  spawnGit(args: string[], options?: GitSpawnOptions): Promise<string>;
  commitFromStdin(message: string, options?: GitCommandOptions): Promise<void>;
}

/** Handed over as git-actions.ts loads: read at the time of use. */
let runners: Runners;

export function useRunners(given: Runners): void {
  runners = given;
}

export const execGit = (args: string[], options?: GitCommandOptions): Promise<string> => runners.execGit(args, options);
export const spawnGit = (args: string[], options?: GitSpawnOptions): Promise<string> => runners.spawnGit(args, options);
export const commitFromStdin = (message: string, options?: GitCommandOptions): Promise<void> => runners.commitFromStdin(message, options);

export function gitCtx(dir: string, ctx?: ActionContext | null): GitCommandOptions {
  return { cwd: dir, signal: ctx?.signal };
}
export function gitSpawnCtx(dir: string, ctx?: ActionContext | null): GitSpawnOptions {
  return { cwd: dir, signal: ctx?.signal, onProgress: ctx?.onProgress };
}

/** The params the dispatcher hands over may be missing; each action names the ones it reads (assertSafePositionalArg and friends check them before use). */
export function args<P>(params: P | null | undefined): P | Record<string, never> {
  return params || {};
}

/** What String() makes of a param, whatever the page sent. */
export const shown = (value: unknown): string => String(value);
