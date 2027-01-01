// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// About how much of the database is of a project, and deleting what is old of it.
import { useState, type ReactNode } from 'react';
import { OLD_DATA_HELP, deletedText, projectSpaceText } from '@axiboard/shared/maintenance-text';
import type { OldDataDeleted } from '@axiboard/shared/maintenance-types';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import { launch } from '../processes/deps';
import { compactNow } from './actions';
import { readProjectData } from './data';
import { OldDataPanel } from './old-data-panel';

interface Deleting {
  readonly open: boolean;
  /** What the last delete did. */
  readonly answer: OldDataDeleted | null;
  /** What compacting after it did. */
  readonly said: string | null;
  readonly choose: () => void;
  readonly close: () => void;
  readonly done: (answer: OldDataDeleted) => void;
  readonly keys: KeyBinding[];
}

function useDeleting(reload: () => void, isAsked: boolean): Deleting {
  const { link, dialogs } = useShell();
  const [open, setOpen] = useState(isAsked);
  const [answer, setAnswer] = useState<OldDataDeleted | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const choose = (): void => {
    setAnswer(null);
    setSaid(null);
    setOpen(true);
  };
  const compact = (): void =>
    launch(
      dialogs,
      compactNow({ link, dialogs }).then((text) => {
        setSaid(text);
        reload();
      }),
    );
  const done = (deleted: OldDataDeleted): void => {
    setAnswer(deleted);
    setOpen(false);
    reload();
  };
  const keys: KeyBinding[] = [{ key: 'd', label: 'delete old data', run: choose }];
  if (answer?.canCompact) keys.push({ key: 'c', label: 'compact now', run: compact });
  return { open, answer, said, choose, close: () => setOpen(false), done, keys };
}

export function ProjectDataView({ target, focused }: ViewProps): ReactNode {
  const projectId = String(target.projectId);
  const size = useLoaded(`database:project:${projectId}`, (link) => readProjectData(link, projectId), ['database-changed']);
  // "Delete old data…" of the project's settings opens the form at once.
  const deleting = useDeleting(size.reload, target.focusOn?.['delete'] !== undefined);
  useKeys(focused && !deleting.open, deleting.keys);
  return (
    <State of={size}>
      {(data) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Message text={projectSpaceText(data.bytes)} tone="text" />
          <Message text={OLD_DATA_HELP} />
          {deleting.answer ? <Message text={deletedText(deleting.answer.deleted)} tone="ok" /> : null}
          {deleting.said ? <Message text={deleting.said} tone="ok" /> : null}
          {deleting.open ? <OldDataPanel projectId={projectId} focused={focused} onDeleted={deleting.done} onCancel={deleting.close} /> : null}
        </box>
      )}
    </State>
  );
}
