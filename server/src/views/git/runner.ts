// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running what takes a while on a repository (a push, a merge, a pull): one at a time, with the progress the computer
// tells, and a way to cancel. A Git Graph action asks first for what it needs (action-form.ts).
import type { GraphAction } from '@axiboard/shared/git-graph-actions';
import { eachInTurn, type FormIo, type FormValues } from '@axiboard/shared/git-graph-form';
import { isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import { useRef, useState } from 'react';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf, useEngineEvent, useShell } from '../../ui/hooks';
import { askForm } from './action-form';

interface Shell {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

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
  /** A Git Graph action on a repository, after what it asks; `about` names the commit it is of. */
  readonly act: (folder: string, action: GraphAction, about?: string) => Promise<boolean>;
  readonly cancel: () => void;
}

interface Asked {
  readonly id: string;
  readonly folder: string;
  readonly action: GraphAction;
}

/** Runs an action, with what was written in its form: a refusal is an error. */
async function runAction({ link, dialogs }: Shell, { id, folder, action }: Asked, values: FormValues): Promise<void> {
  const run: FormIo['run'] = async (actionId, params) => await link.request('run-git-graph-action', id, folder, actionId, params);
  const io: FormIo = { run, runEach: eachInTurn(run), confirm: (text) => dialogs.confirm({ title: 'Are you sure?', text, danger: true }) };
  const answer = action.form ? await action.form.run(values, io) : await run(action.actionId, action.params);
  if (answer?.error) throw new Error(answer.error);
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
    act: async (folder, action, about = '') => {
      const values = action.form ? await askForm(dialogs, action.form, about) : {};
      if (!values) return false;
      return track({ label: action.label.replace(/…$/, ''), actionId: action.actionId, folder, run: () => runAction({ link, dialogs }, { id, folder, action }, values) });
    },
    cancel: () => {
      const now = current.current;
      if (now) void link.request('cancel-git-graph-action', id, now.folder, now.actionId).catch(() => {});
    },
  };
}
