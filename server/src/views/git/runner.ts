// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running what takes a while on a repository (a push, a merge, a pull): one at a time, with the progress the computer
// tells, and a way to cancel.
//
//   await runner.act({ folder, label: 'Fetch', actionId: 'fetchAllRemotes', params });   // why not is a notice
//   const why = await runner.attempt({ ... });                                         // '' when it went through
//
// With nothing of its own running, it shows and stops what another view or window started on the project (git-running.ts).
// A task with no dialog says that it went through where its view was left meanwhile.
import { isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import { useRef, useState, type RefObject } from 'react';
import type { Dialogs } from '../../ui/contract';
import { messageOf, useEngineEvent, useShell } from '../../ui/hooks';
import { outputText, plainText } from '../../ui/plain-text';
import { useStillHere } from '../forges/hooks';
import { endedText, namedRun, useGitRunning } from './git-running';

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
  /** Stops what the line says runs, its own or another's. */
  readonly cancel: () => void;
  /** Stops only what this one runs, for a dialog's own cancel: never a run of another view or window. */
  readonly cancelOwn: () => void;
}

/** As many of the lines a run said as are kept, for why it did not go through. */
const MOST_HEARD = 500;

/** The engine keeps so many of the last lines in the error of a push, a pull or a fetch (git-said.ts). */
const CUT_AT = 10;

/**
 * Why, and after it all that git and its hooks said, where the error holds only the end of it: what is read first is that
 * end, as the desktop shows it.
 */
function inFull(why: string, heard: readonly string[]): string {
  const lines = why.split('\n');
  const isCut = lines.length >= CUT_AT && heard.length > lines.length && heard.includes(outputText(String(lines.at(-1)).trim()));
  return isCut ? [why, '', 'All that was said:', ...heard].join('\n') : why;
}

function useProgress(current: RefObject<Running | null>, heard: RefObject<string[]>, set: (update: (was: Running | null) => Running | null) => void): void {
  useEngineEvent(({ event, args }) => {
    if (event !== 'git-graph-action-progress') return;
    const [told] = args;
    if (!isRecord(told)) return;
    const text = outputText(textOf(told['text']));
    const isOf = (run: Running): boolean => run.folder === told['folderPath'] && run.actionId === told['actionId'];
    if (current.current && isOf(current.current)) heard.current = [...heard.current, text].slice(-MOST_HEARD);
    set((was) => (was && isOf(was) ? { ...was, progress: text } : was));
  });
}

/** What another view or window started on the project: its line, and its end, which the starting window says itself. */
function useElsewhere(id: string, own: RefObject<Running | null>, after: () => void, folder: string | undefined): Running | null {
  const { dialogs } = useShell();
  const running = useGitRunning(id, (ended) => {
    if (!own.current) after();
    if (!ended.mine) dialogs.notice(endedText(ended), ended.error ? 'error' : 'info');
  });
  const first = running?.find((run) => run.folder === folder) ?? running?.[0];
  return first ? { label: namedRun(first), actionId: first.actionId, folder: first.folder, progress: outputText(first.lines.at(-1) ?? '') } : null;
}

/** Says why something did not go through, and that it did where its view is gone. Answers whether it did. */
function said(dialogs: Dialogs, label: string, why: string, here: boolean): boolean {
  if (why) dialogs.notice(outputText(why.startsWith('Wait for ') ? why : `${label}: ${why}`), 'error');
  else if (!here) dialogs.notice(plainText(`${label}: done`));
  return !why;
}

/** `after`: run once a task has ended, well or not. `folder`: the repository on screen, whose run is shown first. */
export function useRunner(id: string, after: () => void, folder?: string): Runner {
  const { link, dialogs } = useShell();
  const stillHere = useStillHere();
  const [running, setRunning] = useState<Running | null>(null);
  const current = useRef<Running | null>(null);
  const heard = useRef<string[]>([]);
  useProgress(current, heard, setRunning);
  const elsewhere = useElsewhere(id, current, after, folder);
  /** '' when the task went through, else why not. */
  const through = async ({ label, actionId, folder, run }: Task): Promise<string> => {
    if (current.current) return `Wait for ${current.current.label} to end`;
    current.current = { label, actionId, folder, progress: '' };
    heard.current = [];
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
  const stop = (now: Running | null): void => {
    if (now) void link.request('cancel-git-graph-action', id, now.folder, now.actionId).catch(() => {});
  };
  return {
    running: running ?? elsewhere,
    // A dialog has a place to read a long reason in; a notice keeps to the end of it.
    attempt: async (action) => inFull(await attempt(action), heard.current),
    // stillHere is asked after the wait: the arguments are read in their order.
    track: async (task) => said(dialogs, task.label, await through(task), stillHere()),
    act: async (action) => said(dialogs, action.label, await attempt(action), stillHere()),
    cancel: () => stop(current.current ?? elsewhere),
    cancelOwn: () => stop(current.current),
  };
}
