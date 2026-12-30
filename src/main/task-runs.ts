// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The runs of the task manager (task-manager.ts): what each one is, its output and how it ends.

import type { NormalizedTask } from './task-config';

const MAX_BUFFER_SIZE = 256 * 1024;

/** The part of a pty process the task manager uses (node-pty's IPty has all of it). */
export interface TaskProcess {
  pid?: number;
  onData(listener: (data: string) => void): unknown;
  onExit(listener: (event: { exitCode: number; signal?: number }) => void): unknown;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
}

export interface PtySpawnOptions {
  name: string;
  cols: number;
  rows: number;
  cwd: string;
  env: Record<string, string>;
}

export interface TaskPty {
  spawn(file: string, args: string[], options: PtySpawnOptions): TaskProcess;
}

export interface TaskLogger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  debug?(...args: unknown[]): void;
}

export type RunState = 'idle' | 'running' | 'exited' | 'failed' | 'stopped';

export interface Run {
  key: string;
  projectPath: string;
  label: string;
  type: string;
  state: RunState;
  outputBuffer: string[];
  outputBufferSize: number;
  subscribers: Set<string>;
  children: Set<string>;
  virtual?: boolean;
  startedAt?: number;
  endedAt?: number | null;
  exitCode?: number | null;
  signal: number | null | undefined;
  error?: string | null;
  stopRequested?: boolean;
  orchestrationPending?: boolean;
  process?: TaskProcess | null;
  exitPromise?: Promise<Run>;
  resolveExit?: ((run: Run) => void) | null;
}

/** A run as the renderer sees it. */
export interface SerializedRun {
  projectPath: string;
  label: string;
  type: string;
  state: RunState;
  running: boolean;
  startedAt?: number;
  endedAt?: number | null;
  exitCode?: number | null;
  signal?: number | null;
  error?: string | null;
  stopRequested: boolean;
  virtual: boolean;
  output?: string;
}

export function taskKey(projectPath: string, label: string): string {
  return `${projectPath}\0${label}`;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What a run tells of itself. One that is serialized has started, so what may be undefined by its type never is. */
function told(run: Run): SerializedRun;
function told(run: Run): object {
  return {
    projectPath: run.projectPath,
    label: run.label,
    type: run.type,
    state: run.state,
    running: run.state === 'running',
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    exitCode: run.exitCode,
    signal: run.signal,
    error: run.error,
    stopRequested: !!run.stopRequested,
    virtual: !!run.virtual,
  };
}

function serialize(run: Run, includeOutput: boolean): SerializedRun {
  const result = told(run);
  if (includeOutput) result.output = run.outputBuffer.join('');
  return result;
}

function trimBuffer(run: Run): void {
  while (run.outputBufferSize > MAX_BUFFER_SIZE && run.outputBuffer.length > 1) {
    run.outputBufferSize -= Buffer.byteLength(String(run.outputBuffer.shift()));
  }
}

/** The run of a task, made the first time. */
function runFor(runs: Map<string, Run>, projectPath: string, task: Pick<NormalizedTask, 'label' | 'type'>): Run {
  const key = taskKey(projectPath, task.label);
  let run = runs.get(key);
  if (!run) {
    run = {
      key,
      projectPath,
      label: task.label,
      type: task.type,
      state: 'idle',
      signal: undefined,
      outputBuffer: [],
      outputBufferSize: 0,
      subscribers: new Set(),
      children: new Set(),
    };
    runs.set(key, run);
  }
  run.type = task.type;
  return run;
}

/** A run starts again: nothing of the last time stays. */
function startAgain(run: Run, virtual: boolean): void {
  run.state = 'running';
  run.virtual = virtual;
  run.startedAt = Date.now();
  run.endedAt = null;
  run.exitCode = null;
  run.signal = null;
  run.error = null;
  run.stopRequested = false;
  run.outputBuffer = [];
  run.outputBufferSize = 0;
  run.children = new Set();
  run.orchestrationPending = virtual;
  run.process = null;
}

export function createRunStore(send: (channel: string, ...args: unknown[]) => void) {
  const runs = new Map<string, Run>();

  function serializeRun(run: Run | undefined | null, includeOutput = false): SerializedRun | null {
    return run ? serialize(run, includeOutput) : null;
  }

  function emitState(run: Run): void {
    send('task-state-changed', serializeRun(run));
  }

  function appendOutput(run: Run | undefined, data: unknown, visited = new Set<string>()): void {
    if (!run || visited.has(run.key)) return;
    visited.add(run.key);
    const text = String(data);
    run.outputBuffer.push(text);
    run.outputBufferSize += Buffer.byteLength(text);
    trimBuffer(run);
    send('task-output', run.projectPath, run.label, text);
    for (const subscriberKey of run.subscribers) {
      appendOutput(runs.get(subscriberKey), text, visited);
    }
  }

  const createRun = (projectPath: string, task: Pick<NormalizedTask, 'label' | 'type'>): Run => runFor(runs, projectPath, task);

  function resetRun(run: Run, { virtual = false }: { virtual?: boolean } = {}): void {
    startAgain(run, virtual);
    emitState(run);
  }

  /** The runs a run stands for: its children when it only orchestrates, else itself. */
  const targetsOf = (run: Run | undefined): (Run | undefined)[] => (run?.virtual ? [...run.children].map((key) => runs.get(key)) : [run]);

  return { runs, serializeRun, emitState, appendOutput, createRun, resetRun, targetsOf };
}

export type RunStore = ReturnType<typeof createRunStore>;

/** What the log says of a process that ended. */
function exitDescription(stopRequested: boolean | undefined, exitCode: number | null, signal: number | null | undefined): string {
  if (stopRequested) return 'Task stopped';
  const code = exitCode == null ? '' : ` with code ${exitCode}`;
  const by = signal ? ` (signal ${signal})` : '';
  return `Task exited${code}${by}`;
}

function exitState(stopRequested: boolean | undefined, exitCode: number | null): RunState {
  if (stopRequested) return 'stopped';
  return exitCode === 0 ? 'exited' : 'failed';
}

export function createRunEnds({ runs, appendOutput, emitState }: RunStore) {
  /** A run that only orchestrates ends when none of its children runs any more. */
  function syncCompound(run: Run | undefined): void {
    if (!run?.virtual || run.state !== 'running' || run.orchestrationPending) return;
    const children = [...run.children].map((key) => runs.get(key)).filter((child): child is Run => !!child);
    if (children.some((child) => child.state === 'running')) return;
    run.endedAt = Date.now();
    if (run.stopRequested || children.some((child) => child.state === 'stopped')) run.state = 'stopped';
    else if (children.some((child) => child.state === 'failed')) run.state = 'failed';
    else run.state = 'exited';
    emitState(run);
  }

  function finishRun(run: Run, exitCode: number | null, signal: number | null | undefined): void {
    appendOutput(run, `\r\n[${exitDescription(run.stopRequested, exitCode, signal)}]\r\n`);
    run.endedAt = Date.now();
    run.exitCode = exitCode;
    run.signal = signal;
    run.process = null;
    run.state = exitState(run.stopRequested, exitCode);
    emitState(run);
    if (run.resolveExit) run.resolveExit(run);
    run.resolveExit = null;
    for (const subscriberKey of run.subscribers) syncCompound(runs.get(subscriberKey));
  }

  return { syncCompound, finishRun };
}

export type RunEnds = ReturnType<typeof createRunEnds>;
