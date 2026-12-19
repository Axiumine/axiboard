// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog that is open over the Pipelines view, if any: a confirmation of a change, "Run pipeline", or a schedule.
import type { ReactElement } from 'react';
import { ConfirmDialog } from '../../actions/run/ConfirmDialog';
import { RunDialog } from './RunDialog';
import { ScheduleDialog } from './ScheduleDialog';
import type { Dialog, PipelinesStore } from './store';

function Confirm({ store, dialog }: Readonly<{ store: PipelinesStore; dialog: Extract<Dialog, { kind: 'confirm' }> }>): ReactElement {
  const submit = async (): Promise<void> => {
    const answer = await store.edit(dialog.params);
    if (!answer.ok) throw new Error(answer.error ?? 'GitLab did not do it.');
    store.openDialog(null);
    dialog.after?.(answer);
  };
  return (
    <ConfirmDialog title={dialog.title} primaryLabel={dialog.primaryLabel} danger={dialog.danger} onSubmit={submit} onCancel={() => store.openDialog(null)}>
      <p>{dialog.body}</p>
    </ConfirmDialog>
  );
}

export function Dialogs({ store }: Readonly<{ store: PipelinesStore }>): ReactElement | null {
  const { dialog } = store;
  if (!dialog) return null;
  if (dialog.kind === 'confirm') return <Confirm store={store} dialog={dialog} />;
  if (dialog.kind === 'run') return <RunDialog store={store} />;
  return <ScheduleDialog store={store} schedule={dialog.schedule} />;
}
