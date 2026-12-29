// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running what takes a while on a repository (a push, a merge, a pull): one at a time, with the progress the computer
// tells, and a way to cancel. A Git Graph action asks first for what it needs: a name, or a yes.
import { forceRetry, type GraphAction } from '@axiboard/shared/git-graph-actions';
import { isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import { useRef, useState } from 'react';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf, useEngineEvent, useShell } from '../../ui/hooks';

export interface Running {
  readonly label: string;
  readonly actionId: string;
  readonly folder: string;
  readonly progress: string;
}

export interface Task {
  readonly label: string;
  readonly actionId: string;
  readonly folder: string;
  readonly run: () => Promise<unknown>;
}

export interface Runner {
  readonly running: Running | null;
  /** Runs one task; a second one waits for the user to ask again. Answers whether it ran and went through. */
  readonly track: (task: Task) => Promise<boolean>;
  /** A Git Graph action on a repository, after what it asks. */
  readonly act: (folder: string, action: GraphAction) => Promise<boolean>;
  readonly cancel: () => void;
}

/** The action with the name it asked for and after its yes; null when the user leaves it. */
export async function prepared(dialogs: Dialogs, action: GraphAction): Promise<GraphAction | null> {
  let next = action;
  if (action.prompt) {
    const { title, key, initial } = action.prompt;
    const value = (await dialogs.prompt({ title, initial: initial ?? '' }))?.trim();
    if (!value) return null;
    next = { ...action, params: { ...action.params, [key]: value } };
  }
  if (next.confirm && !(await dialogs.confirm({ title: next.label, text: next.confirm, danger: next.destructive === true }))) return null;
  return next;
}

/** One run of an action: a refusal is an error, but a branch that is not merged offers to force. */
async function runAction(link: Link, dialogs: Dialogs, { id, folder, action }: { id: string; folder: string; action: GraphAction }): Promise<void> {
  const answer = await link.request('run-git-graph-action', id, folder, action.actionId, action.params);
  if (!answer.error) return;
  const retry = forceRetry(action, answer.error);
  const forced = retry && (await prepared(dialogs, retry));
  if (!forced) throw new Error(answer.error);
  await runAction(link, dialogs, { id, folder, action: forced });
}

function useProgress(set: (update: (was: Running | null) => Running | null) => void): void {
  useEngineEvent(({ event, args }) => {
    if (event !== 'git-graph-action-progress') return;
    const [told] = args;
    if (!isRecord(told)) return;
    set((was) => (was && was.folder === told['folderPath'] && was.actionId === told['actionId'] ? { ...was, progress: textOf(told['text']) } : was));
  });
}

/** `after`: run once a task has ended, well or not. */
export function useRunner(id: string, after: () => void): Runner {
  const { link, dialogs } = useShell();
  const [running, setRunning] = useState<Running | null>(null);
  const current = useRef<Running | null>(null);
  useProgress(setRunning);
  const track = async ({ label, actionId, folder, run }: Task): Promise<boolean> => {
    if (current.current) {
      dialogs.notice(`Wait for ${current.current.label} to end`, 'error');
      return false;
    }
    current.current = { label, actionId, folder, progress: '' };
    setRunning(current.current);
    let done = true;
    try {
      await run();
    } catch (error) {
      dialogs.notice(`${label}: ${messageOf(error)}`, 'error');
      done = false;
    }
    current.current = null;
    setRunning(null);
    after();
    return done;
  };
  return {
    running,
    track,
    act: async (folder, action) => {
      const ready = await prepared(dialogs, action);
      if (!ready) return false;
      return track({ label: ready.label, actionId: ready.actionId, folder, run: () => runAction(link, dialogs, { id, folder, action: ready }) });
    },
    cancel: () => {
      const now = current.current;
      if (now) void link.request('cancel-git-graph-action', id, now.folder, now.actionId).catch(() => {});
    },
  };
}
