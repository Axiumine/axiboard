// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's changes: with a confirmation in a dialog, or at once.
import type * as React from 'react';
import { FormDialog } from '../../../ui/FormDialog';
import { actApi, actRemoteOpts } from './controller';
import type { ActionsTabController, Answer } from './controller';

interface ConfirmOptions {
  title: string;
  body: React.ReactNode;
  primaryLabel: string;
  danger?: boolean;
  cancelLabel?: string;
  params: Record<string, unknown> | (() => Record<string, unknown>);
  focusSelector?: string;
  after?: ((result: Answer) => void) | null;
}

/**
 * A confirmation that runs one change (actions-edits.js): its error stays in
 * the dialog, success closes it, shows GitHub's words and reads again.
 */
export function actConfirm(controller: ActionsTabController, { title, body, primaryLabel, danger = false, cancelLabel = 'Cancel', params, focusSelector = '.gg-dialog-cancel', after = null }: ConfirmOptions): void {
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const state = controller.state;
  state.dialogOpen = true;
  controller.showDialog(
    <FormDialog
      title={title}
      primaryLabel={primaryLabel}
      cancelLabel={cancelLabel}
      primaryDanger={danger}
      focusSelector={focusSelector}
      className="pr-dialog act-dialog"
      onCancel={() => {
        state.dialogOpen = false;
        controller.closeDialog();
      }}
      onSubmit={async () => {
        const values = typeof params === 'function' ? params() : params;
        const result = await actApi('editActions', controller.project.id, repo.path, actRemoteOpts(data, values));
        if (!result.ok) throw new Error(result.error || 'GitHub did not do it.');
        controller.closeDialog();
        state.dialogOpen = false;
        controller.setNotice({ kind: 'ok', text: result.message || 'Done.' });
        if (after) after(result);
        // GitHub takes a moment to show a new run, a cancelled one or a re-run.
        controller.refreshSoon();
      }}
    >
      {body}
    </FormDialog>,
  );
}

/** A change that needs no confirming (as GitHub's Enable workflow): done, then a notice either way. */
export async function actEditNow(controller: ActionsTabController, params: Record<string, unknown>, after: ((result: Answer) => void) | null = null): Promise<void> {
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const result = await actApi('editActions', controller.project.id, repo.path, actRemoteOpts(data, params));
  controller.setNotice(result.ok ? { kind: 'ok', text: result.message || 'Done.' } : { kind: 'error', text: result.error || 'GitHub did not do it.' });
  if (result.ok && after) after(result);
  controller.refreshSoon();
}
