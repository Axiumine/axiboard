// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running what takes a while on a repository (a push, a merge, a pull): one at a time, with the progress the computer
// tells, and a way to cancel.
//
//   await runner.act({ folder, label: 'Fetch', actionId: 'fetchAllRemotes', params });   // why not is a notice
//   const why = await runner.attempt({ ... });                                         // '' when it went through
import { isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import { useRef, useState } from 'react';
import { messageOf, useEngineEvent, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';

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

/** A Git Graph action on a repository; `label` is what is said of it while it runs. */
export interface Action {
  readonly folder: string;
  readonly label: string;
  readonly actionId: string;
  readonly params: Readonly<Record<string, unknown>>;
}

export interface Runner {
  readonly running: Running | null;
  /** Runs one task; a second one waits for the user to ask again. Answers whether it ran and went through. */
  readonly track: (task: Task) => Promise<boolean>;
  /** One action: '' when it went through, else why it did not, for the dialog that asked for it to say. */
  readonly attempt: (action: Action) => Promise<string>;
  /** The same, saying why by itself. */
  readonly act: (action: Action) => Promise<boolean>;
  readonly cancel: () => void;
}

function useProgress(set: (update: (was: Running | null) => Running | null) => void): void {
  useEngineEvent(({ event, args }) => {
    if (event !== 'git-graph-action-progress') return;
    const [told] = args;
    if (!isRecord(told)) return;
    set((was) => (was && was.folder === told['folderPath'] && was.actionId === told['actionId'] ? { ...was, progress: plainText(textOf(told['text'])) } : was));
  });
}

/** `after`: run once a task has ended, well or not. */
export function useRunner(id: string, after: () => void): Runner {
  const { link, dialogs } = useShell();
  const [running, setRunning] = useState<Running | null>(null);
  const current = useRef<Running | null>(null);
  useProgress(setRunning);
  /** '' when the task went through, else why not. */
  const through = async ({ label, actionId, folder, run }: Task): Promise<string> => {
    if (current.current) return `Wait for ${current.current.label} to end`;
    current.current = { label, actionId, folder, progress: '' };
    setRunning(current.current);
    let why = '';
    try {
      await run();
    } catch (error) {
      why = messageOf(error);
    }
    current.current = null;
    setRunning(null);
    after();
    return why;
  };
  const attempt = ({ folder, label, actionId, params }: Action): Promise<string> =>
    through({
      label,
      actionId,
      folder,
      run: async () => {
        const answer = await link.request('run-git-graph-action', id, folder, actionId, params);
        if (answer.error) throw new Error(answer.error);
      },
    });
  const said = (label: string, why: string): boolean => {
    if (why) dialogs.notice(plainText(why.startsWith('Wait for ') ? why : `${label}: ${why}`), 'error');
    return !why;
  };
  return {
    running,
    attempt,
    track: async (task) => said(task.label, await through(task)),
    act: async (action) => said(action.label, await attempt(action)),
    cancel: () => {
      const now = current.current;
      if (now) void link.request('cancel-git-graph-action', id, now.folder, now.actionId).catch(() => {});
    },
  };
}
