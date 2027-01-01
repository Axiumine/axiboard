// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How old, which parts, with how much there is of each, and deleting them after asking. The history can be downloaded
// first, in the form's place, as on the desktop.
import { useState, type ReactNode } from 'react';
import { OLD_DATA_WARNING } from '@axiboard/shared/maintenance-text';
import type { OldDataDeleted } from '@axiboard/shared/maintenance-types';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Form, Message } from '../../ui/kit';
import { launch } from '../processes/deps';
import { downloadHistoryNow } from '../projects/history';
import { deleteOld } from './actions';
import { readProjectData } from './data';
import { NEW_FORM, chosenParts, dayProblem, formDay, formFields, formFrom } from './old-data-form';

export interface OldDataPanelProps {
  readonly projectId: string;
  readonly focused: boolean;
  readonly onDeleted: (answer: OldDataDeleted) => void;
  readonly onCancel: () => void;
}

export function OldDataPanel({ projectId, focused, onDeleted, onCancel }: OldDataPanelProps): ReactNode {
  const { link, dialogs } = useShell();
  const [form, setForm] = useState(NEW_FORM);
  const now = new Date();
  const day = formDay(form, now);
  const problem = dayProblem(form, now);
  // A day not written yet is not asked of.
  const counted = useLoaded(`database:old:${projectId}:${problem ? '' : day}`, (from) => (problem ? Promise.resolve(null) : readProjectData(from, projectId, day)), ['database-changed']);
  const old = counted.data?.old ?? null;
  const remove = (): void => {
    if (problem) {
      dialogs.notice(problem, 'error');
      return;
    }
    const { parts, counts } = chosenParts(form, old);
    if (!parts.length) {
      dialogs.notice('Nothing that old is chosen.');
      return;
    }
    launch(
      dialogs,
      deleteOld({ link, dialogs }, { projectId, day, parts, counts }).then((answer) => {
        if (answer) onDeleted(answer);
      }),
    );
  };
  const canDownload = link.has('prepare-history-download');
  const downloadFirst = (): void => {
    onCancel();
    launch(dialogs, downloadHistoryNow({ link, dialogs }, projectId));
  };
  useKeys(focused, canDownload ? [{ key: 'ctrl+o', label: 'download the history first', run: downloadFirst }] : []);
  return (
    <>
      <Message text={canDownload ? `${OLD_DATA_WARNING} ctrl+o downloads the history first.` : OLD_DATA_WARNING} tone="warning" />
      {counted.error ? <Message text={`Error: ${counted.error}`} tone="danger" /> : null}
      <Form fields={formFields(form, old, now)} focused={focused} submitLabel="Delete…" onSubmit={remove} onCancel={onCancel} onChange={(values) => setForm(formFrom(values))} />
    </>
  );
}
