// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// actConfirm of project-actions-view.js for the management pages: a
// confirmation (a React <FormDialog>, drawn beside the page by ManageView)
// that runs one change through editActions: its error stays in the dialog,
// success closes it, shows GitHub's words and reads again.
import type { ReactNode } from 'react';
import { FormDialog } from '../../../ui/FormDialog';
import { callApi } from './controller';
import type { ManageController } from './controller';
import type { Failure } from './types';

export interface ConfirmOptions {
  title: string;
  body: ReactNode;
  primaryLabel: string;
  danger?: boolean;
  cancelLabel?: string;
  params: Record<string, unknown> | (() => Record<string, unknown>);
  focusSelector?: string;
  after?: (result: { ok: true; message?: string }) => void;
}

export function confirmEdit(controller: ManageController, options: ConfirmOptions): void {
  const { title, body, primaryLabel, danger = false, cancelLabel = 'Cancel', params, focusSelector = '.gg-dialog-cancel', after = null } = options;
  const { host } = controller;
  host.setDialogOpen(true);
  controller.showDialog(
    <FormDialog
      title={title}
      primaryLabel={primaryLabel}
      cancelLabel={cancelLabel}
      primaryDanger={danger}
      focusSelector={focusSelector}
      className="pr-dialog act-dialog"
      onCancel={() => {
        host.setDialogOpen(false);
        controller.closeDialog();
      }}
      onSubmit={async () => {
        const values = typeof params === 'function' ? params() : params;
        const remote = host.remote();
        const result = await callApi<{ ok: true; message?: string } | Failure | undefined>('editActions', host.projectId, host.repoPath, remote ? { remote, ...values } : { ...values });
        if (!result?.ok) throw new Error(result?.error || 'GitHub did not do it.');
        controller.closeDialog();
        host.setDialogOpen(false);
        host.setNotice({ kind: 'ok', text: result.message || 'Done.' });
        if (after) after(result);
        // GitHub takes a moment to show a new run, a cancelled one or a re-run.
        host.refreshSoon();
      }}
    >
      {body}
    </FormDialog>,
  );
}
