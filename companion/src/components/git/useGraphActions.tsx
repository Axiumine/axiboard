// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running the Git Graph's actions on the computer: what each asks first (the desktop's dialog, as a sheet, or a question
// when there is nothing to fill), one action at a time with its progress and a way to stop it, and why it failed.
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert } from 'react-native';

import { ActionFormSheet } from '@/components/git/ActionFormSheet';
import { openRepoTerminal } from '@/components/git/useGraphCommands';
import { usesNetwork, type GraphAction } from '@/git/actions';
import { onDesktopEvent, request } from '@/store/connection';
import { eachInTurn, isOn, startValues, type ActionForm, type FormAnswer, type FormIo, type FormValues } from '@axiboard/shared/git-graph-form';

// A push or a fetch may take the computer up to two minutes.
const ACTION_TIMEOUT_MS = 130_000;

type Task = { label: string; actionId: string; folder: string };
type Asked = { action: GraphAction; form: ActionForm; folder: string; about: string };

/** The repositories whose commits are checked out with no question, until the app is closed ("Always Accept"). */
const accepted = new Set<string>();

/** "Are you sure?", in the desktop's words. */
const sure = (text: string): Promise<boolean> =>
  new Promise((resolve) => {
    Alert.alert(
      'Are you sure?',
      text,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });

/**
 * The command of an interactive rebase, which the computer writes and does not run: nothing is typed in the terminal, the
 * user pastes it there, as the desktop has it.
 */
function offerCommand(projectId: string, folder: string, command: string): void {
  const copy = () => Clipboard.setStringAsync(command).catch(() => {});
  Alert.alert('Interactive rebase', `Run this in a terminal of the repository:\n\n${command}`, [
    { text: 'Close', style: 'cancel' },
    { text: 'Copy', onPress: () => void copy() },
    { text: 'Copy and open a terminal', onPress: () => void copy().then(() => openRepoTerminal(projectId, folder)) },
  ]);
}

export type GraphActions = {
  running: (Task & { progress: string }) | null;
  /** Whether it must wait: what talks to a remote goes one at a time, as on the desktop. */
  waits: (action: Pick<GraphAction, 'actionId'>) => boolean;
  /** Runs what asks nothing. */
  run: (action: Omit<GraphAction, 'form'>, folder: string) => Promise<void>;
  /** Runs an action of a row, after what it asks. `about` names the row. */
  choose: (action: GraphAction, folder: string, about: string) => void;
  /** Any other work on a repository, with the same progress and stop. */
  track: (task: Task, work: () => Promise<FormAnswer | undefined>) => Promise<void>;
  stop: () => void;
  /** The sheet of the action that is asking. */
  sheet: ReactNode;
};

/** `onSettled`: once an action on a folder has ended, well or not. */
export function useGraphActions(projectId: string, folders: readonly string[], onSettled: (folder: string) => void): GraphActions {
  const [running, setRunning] = useState<GraphActions['running']>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  // The sheet in sight as an answer comes: one that was hidden leaves its error to a message.
  const inSight = useRef<Asked | null>(null);
  const ask = (next: Asked | null) => {
    inSight.current = next;
    setAsked(next);
  };

  useEffect(
    () =>
      onDesktopEvent((event, args) => {
        if (event !== 'git-graph-action-progress' || !folders.includes(args[0]?.folderPath)) return;
        const { actionId, folderPath, text } = args[0];
        setRunning((now) => (now && now.actionId === actionId && now.folder === folderPath ? { ...now, progress: text } : now));
      }),
    [folders],
  );

  const perform = async (task: Task, work: () => Promise<FormAnswer | undefined>): Promise<FormAnswer> => {
    setRunning({ ...task, progress: '' });
    try {
      return (await work()) ?? {};
    } catch (error) {
      return { error: (error as Error).message };
    } finally {
      setRunning(null);
      onSettled(task.folder);
    }
  };
  const waits: GraphActions['waits'] = (action) => !!running && usesNetwork(action);
  const track: GraphActions['track'] = async (task, work) => {
    const { error } = await perform(task, work);
    if (error) Alert.alert(task.label, error);
  };
  const call = (actionId: string, params: Record<string, unknown>, folder: string) => request<FormAnswer>('run-git-graph-action', [projectId, folder, actionId, params], { timeoutMs: ACTION_TIMEOUT_MS });
  const run: GraphActions['run'] = async (action, folder) => {
    if (!waits(action)) await track({ ...action, folder }, () => call(action.actionId, action.params, folder));
  };
  const ioOf = ({ action, folder }: Asked): FormIo => {
    const run: FormIo['run'] = (actionId, params) => perform({ label: action.label.replace(/…$/, ''), actionId, folder }, () => call(actionId, params, folder));
    return { run, runEach: eachInTurn(run), confirm: sure };
  };
  const here = (folder: string) => `${projectId}\n${folder}`;

  const send = async (one: Asked, values: FormValues): Promise<FormAnswer | null> => {
    const answer = await one.form.run(values, ioOf(one));
    if (answer && !answer.error && isOn(values, 'always')) accepted.add(here(one.folder));
    const shown = inSight.current === one;
    if (answer?.error && !shown) Alert.alert(one.form.title, answer.error);
    if (answer && !answer.error && shown) ask(null);
    if (typeof answer?.command === 'string') offerCommand(projectId, one.folder, answer.command);
    return answer;
  };

  const choose: GraphActions['choose'] = (action, folder, about) => {
    const { form } = action;
    if (!form) return void run(action, folder);
    if (waits(action)) return;
    const one = { action, form, folder, about };
    const go = () => void send(one, startValues(form));
    if (form.id === 'checkoutcommit' && accepted.has(here(folder))) go();
    else if (form.fields.length) ask(one);
    else {
      Alert.alert(form.title, [form.warning ?? form.hint, about].filter(Boolean).join('\n\n'), [
        { text: 'Cancel', style: 'cancel' },
        { text: form.submit, style: form.danger ? 'destructive' : 'default', onPress: go },
      ]);
    }
  };

  return {
    running,
    waits,
    run,
    choose,
    track,
    stop: () => {
      if (running) request('cancel-git-graph-action', [projectId, running.folder, running.actionId]).catch(() => {});
    },
    sheet: asked ? <ActionFormSheet key={`${asked.folder}\n${asked.about}\n${asked.form.id}`} form={asked.form} about={asked.about} progress={running?.progress ?? ''} onSend={(values) => send(asked, values)} onClose={() => ask(null)} /> : null,
  };
}
