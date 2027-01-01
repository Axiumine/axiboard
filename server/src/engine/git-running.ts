// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git actions that the windows of this program started and that still run, with what they told last. A commit waits
// for its hooks: it is known here, for its repository, after the view that started it is left, and in a second window.
import { PULL_ACTION_ID } from '@axiboard/shared/git-answers';
import { isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import type { GitEnded, GitRunning } from '../link/link';
import { GIT_RUNNING } from '../link/window-wire';
import type { RawCalls } from './link';

/** As many lines as the commit's panel shows. */
const MOST_LINES = 8;

/** The calls that run something on a repository, and what each runs: the project and the folder come first. */
const ACTIONS = new Map<string, (params: readonly unknown[]) => string>([
  ['commit-project-git-staged', () => 'commitStaged'],
  ['pull-project-git-branch', () => PULL_ACTION_ID],
  ['run-git-graph-action', (params) => textOf(params[2])],
]);

/** The events of one window. */
type Emit = (event: 'git-running-changed', args: unknown[]) => void;

interface Run extends GitRunning {
  lines: readonly string[];
}

interface Kept {
  readonly running: Set<Run>;
  readonly windows: Set<Emit>;
}

interface Call {
  readonly method: string;
  readonly params: readonly unknown[];
  /** Of the window that makes it. */
  readonly emit: Emit;
  readonly call: () => Promise<unknown>;
}

export interface GitRuns {
  /** The calls of one window, what they start noted; `emit` is that window's events. */
  readonly window: (raw: RawCalls, emit: Emit) => { readonly raw: RawCalls; readonly leave: () => void };
  /** Hears what the engine sends to its windows: what an action tells as it runs. */
  readonly hear: (channel: string, args: readonly unknown[]) => void;
  readonly list: () => GitRunning[];
}

/** An action that did not go through is answered with why, not with an error. */
const errorOf = (answer: unknown): string => (isRecord(answer) && typeof answer['error'] === 'string' ? answer['error'] : '');

/** The call, noted while it runs, and its end told to every window. */
async function noted({ running, windows }: Kept, { method, params, emit, call }: Call): Promise<unknown> {
  const actionId = ACTIONS.get(method)?.(params);
  if (!actionId) return call();
  const run: Run = { id: textOf(params[0]), folder: textOf(params[1]), actionId, lines: [] };
  running.add(run);
  for (const told of windows) told('git-running-changed', []);
  let error = '';
  try {
    const answer = await call();
    error = errorOf(answer);
    return answer;
  } catch (failed) {
    error = failed instanceof Error ? failed.message : String(failed);
    throw failed;
  } finally {
    running.delete(run);
    for (const told of windows) {
      const ended: GitEnded = { id: run.id, folder: run.folder, actionId, error, mine: told === emit };
      told('git-running-changed', [ended]);
    }
  }
}

export function createGitRuns(): GitRuns {
  const kept: Kept = { running: new Set(), windows: new Set() };
  const list = (): GitRunning[] => [...kept.running].map(({ id, folder, actionId, lines }) => ({ id, folder, actionId, lines }));
  return {
    list,
    hear: (channel, [told]) => {
      if (channel !== 'git-graph-action-progress' || !isRecord(told)) return;
      for (const run of kept.running) {
        if (run.folder === told['folderPath'] && run.actionId === told['actionId']) run.lines = [...run.lines, textOf(told['text'])].slice(-MOST_LINES);
      }
    },
    window: (raw, emit) => {
      kept.windows.add(emit);
      return {
        raw: {
          request: (method, params) => noted(kept, { method, params, emit, call: () => raw.request(method, params) }),
          // A second window asks over its socket, as it asks for the rest.
          computer: async (method, params) => (method === GIT_RUNNING ? list() : await noted(kept, { method, params, emit, call: () => raw.computer(method, params) })),
          methods: raw.methods,
        },
        leave: () => {
          kept.windows.delete(emit);
        },
      };
    },
  };
}
