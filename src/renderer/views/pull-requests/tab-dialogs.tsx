// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of a pull request's actions (Merge, Convert to draft, Ready for
// review, Close, Reopen): each asks first, and its refusal stays in it. tab.tsx
// gives them out.
import { createRef, type ReactNode } from 'react';
import { mergeAllowed } from '../agent-profiles/landing-guard';
import { prMergeBlock } from './list-helpers';
import { prApi, type ChangeAnswer } from './pr-api';
import { host } from './tab-host';
import { prRemoteOpts, prRepoState, type Pr, type PrTabState, type Project } from './tab-model';
import { PR_ACTION_COPY, PrActionDialog, PrConfirmBody, PrMergeBody, type PrAction } from './tab-parts';
import { prLoad } from './tab-reading';

/** The pull request an action is on. */
export type PrTarget = { project: Project; state: PrTabState; repoPath: string; pr: Pr };

/** Run one action from its dialog: an error stays in the dialog, success closes it and reads the list again. */
export async function prRunAction({ project, state, repoPath, pr }: PrTarget, params: Record<string, unknown>, handle: { close: () => void }): Promise<void> {
  const data = prRepoState(project.id, state, repoPath);
  // A review the project asks before landing.
  if (params.action === 'merge' && !(await mergeAllowed(project.id, repoPath, params.headOid))) throw new Error('Not merged: the review is missing.');
  const result = await prApi<ChangeAnswer>('runPullRequestAction', project.id, repoPath, prRemoteOpts(data, { number: pr.number, ...params }));
  if (!result.ok) throw new Error(result.error || 'GitHub did not do it.');
  handle.close();
  state.dialogOpen = false;
  host().setNotice(project, state, { kind: 'ok', text: result.message || 'Done.' });
  // The files of a merged or closed pull request stay as they were.
  void prLoad(project, state, repoPath, { quiet: true });
}

export type ActionDialogOptions = {
  title: string;
  body: ReactNode;
  primaryLabel: string;
  primaryDanger?: boolean;
  focusSelector?: string;
  params: () => Record<string, unknown>;
};

/** A confirmation of one action over a pull request: a form dialog the tab draws beside its tree. */
export function prOpenActionDialog(target: PrTarget, { title, body, primaryLabel, primaryDanger = false, focusSelector, params }: ActionDialogOptions): boolean {
  const { project, state, repoPath } = target;
  const ctl = host().projectController(project.id);
  if (!ctl) return false;
  let failed = false;
  state.dialogOpen = true;
  ctl.showDialog(
    <PrActionDialog
      title={title}
      primaryLabel={primaryLabel}
      primaryDanger={primaryDanger}
      {...(focusSelector ? { focusSelector } : {})}
      onCancel={() => {
        state.dialogOpen = false;
        ctl.closeDialog();
        // A refused action may mean the list is behind GitHub (new commits, a merge elsewhere).
        if (failed) void prLoad(project, state, repoPath, { quiet: true });
      }}
      onSubmit={async () => {
        try {
          await prRunAction(target, params(), { close: () => ctl.closeDialog() });
        } catch (err) {
          failed = true;
          throw err;
        }
      }}
    >
      {body}
    </PrActionDialog>,
  );
  return true;
}

const isAction = (action: string): action is PrAction => Object.hasOwn(PR_ACTION_COPY, action);

export function prConfirmDialog(target: PrTarget, action: string): boolean {
  if (!isAction(action)) return false;
  const copy = PR_ACTION_COPY[action];
  return prOpenActionDialog(target, {
    title: copy.title,
    body: <PrConfirmBody pr={target.pr} action={action} />,
    primaryLabel: copy.primary,
    primaryDanger: !!copy.danger,
    focusSelector: '.gg-dialog-cancel',
    params: () => ({ action }),
  });
}

export function prMergeDialog(project: Project, state: PrTabState, repoPath: string, pr: Pr): boolean {
  const data = prRepoState(project.id, state, repoPath);
  const repo = data.open?.repo;
  if (prMergeBlock(pr, repo)) return false;
  const method = createRef<HTMLSelectElement>();
  const deleteBox = createRef<HTMLInputElement>();
  return prOpenActionDialog(
    { project, state, repoPath, pr },
    {
      title: `Merge pull request #${pr.number}`,
      body: <PrMergeBody pr={pr} repo={repo} methodRef={method} deleteRef={deleteBox} />,
      primaryLabel: 'Merge',
      focusSelector: '#pr-merge-method',
      params: () => mergeParams(method.current?.value, !!deleteBox.current?.checked, pr),
    },
  );
}

/**
 * What the merge dialog asks gh for. Read once the dialog is busy, when
 * every field is disabled: so a fork's branch is told apart by the pull
 * request, not by its disabled checkbox.
 */
function mergeParams(method: string | undefined, deleteChecked: boolean, pr: Pr): Record<string, unknown> {
  const params: Record<string, unknown> = { action: 'merge', method, deleteBranch: !pr.crossRepository && deleteChecked };
  if (/^[0-9a-f]{40}$/.test(pr.headOid || '')) params.headOid = pr.headOid;
  return params;
}

/** mergeParams over the dialog's fields, found by their ids in `dialog`. */
export function prMergeParams(dialog: ParentNode, pr: Pr): Record<string, unknown> {
  const method = dialog.querySelector<HTMLSelectElement>('#pr-merge-method')?.value;
  const deleteBox = dialog.querySelector<HTMLInputElement>('#pr-merge-delete');
  return mergeParams(method, !!(deleteBox && deleteBox.checked), pr);
}
