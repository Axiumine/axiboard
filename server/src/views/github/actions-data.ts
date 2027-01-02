// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Actions pages share: how a state reads in a terminal, the changes and the context they take.
import { runState, type StateBucket } from '@axiboard/shared/actions-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { EditParams } from '@axiboard/shared/remote/dto-actions';
import { useCopy } from '../../ui/clipboard';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import type { Dialogs } from '../../ui/contract';
import type { Tone } from '../../ui/kit';
import type { Link } from '../../link/link';
import { useChange, type Change } from '../forges/hooks';
import { withRemote } from '../forges/repo';

const LOOKS: Record<StateBucket, { mark: string; tone: Tone }> = {
  success: { mark: '✓', tone: 'ok' },
  failure: { mark: '✕', tone: 'danger' },
  cancelled: { mark: '⊘', tone: 'muted' },
  skipped: { mark: '⊘', tone: 'muted' },
  neutral: { mark: '–', tone: 'muted' },
  action: { mark: '!', tone: 'warning' },
  running: { mark: '●', tone: 'warning' },
  queued: { mark: '○', tone: 'muted' },
  waiting: { mark: '◷', tone: 'warning' },
};

/** The mark and the colour of a kind of state. */
export const lookOf = (bucket: StateBucket): { mark: string; tone: Tone } => LOOKS[bucket];

/** The mark, its colour and the word of a run, a job or a step: a state is never a colour alone. */
export function stateOf(item: { status?: string | null; conclusion?: string | null }): { mark: string; tone: Tone; label: string } {
  const state = runState(item.status, item.conclusion);
  return { ...LOOKS[state.bucket], label: state.label };
}

export interface ActionsContext {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly copy: (text: string) => boolean;
  readonly change: Change;
  readonly ref: RepoRef;
}

export function useActionsContext(ref: RepoRef, after: () => void): ActionsContext {
  const { link, dialogs } = useShell();
  const copy = useCopy();
  return { link, dialogs, copy, change: useChange(after), ref };
}

/** One change to GitHub Actions; its message says what happened. */
export function editActions({ change, link, ref }: ActionsContext, params: EditParams): Promise<boolean> {
  return change.send(async () => link.request('edit-actions', ref.projectId, ref.folder, withRemote(ref, { ...params })), 'Done.', 'GitHub did not do it.');
}

/** The change, asked first. */
export async function askedEdit(context: ActionsContext, asked: { title: string; text: string; yes: string }, params: EditParams): Promise<boolean> {
  // What it names (a cache, a runner, a workflow) is often others' words.
  const shown = { ...asked, title: plainText(asked.title), text: plainText(asked.text) };
  return (await context.dialogs.confirm({ ...shown, danger: true })) ? await editActions(context, params) : false;
}
