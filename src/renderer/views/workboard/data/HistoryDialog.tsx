// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was deleted from a table and can still be had back, and what agents changed in it, each with Revert.
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { TableHistory } from '../../../../../shared/src/workboard/data/answers';
import { messageOf } from '../../../../common/unknown-values';
import { make, type Open } from './context';
import { Dialog } from './Dialog';

const when = (at: string): string => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function HistoryDialog({ open, projectId, onClose }: Readonly<{ open: Open; projectId: string; onClose: () => void }>): ReactElement {
  const { host, model, title, warn } = open;
  const [history, setHistory] = useState<TableHistory | null>(null);
  const load = useCallback(() => {
    host.history(projectId, model.id).then(
      (answer) => {
        if ('error' in answer) warn(answer.error);
        else setHistory(answer);
      },
      (cause: unknown) => warn(messageOf(cause)),
    );
  }, [host, projectId, model, warn]);
  useEffect(load, [load, open.state.rev]);
  const revert = (changeId: string): void => {
    void host.revert(projectId, changeId).then((answer) => {
      if (!answer.ok) warn(answer.error ?? 'This could not be taken back.');
      load();
    });
  };
  return (
    <Dialog title="Recently deleted and changes" onClose={onClose}>
      <h3>Deleted records</h3>
      {history?.deleted.length === 0 && <p className="wbd-faint">Nothing. What is deleted stays here for 30 days.</p>}
      {history?.deleted.map(({ record, deletedAt }) => (
        <div key={record.id} className="wbd-history">
          <span className="wbd-cut">{(record.values[title.id] as string | undefined) ?? 'Untitled'}</span>
          <span className="wbd-faint">{when(deletedAt)}</span>
          <button type="button" className="wbd-btn" onClick={() => make(open, [{ op: 'restore', id: record.id }], 'Restored.')}>
            Restore
          </button>
        </div>
      ))}
      <h3>Changed by agents</h3>
      {history?.changes.length === 0 && <p className="wbd-faint">Nothing.</p>}
      {history?.changes.map((change) => (
        <div key={change.id} className="wbd-history">
          <span className="wbd-cut">
            {change.by.name}: {change.summary}
          </span>
          <span className="wbd-faint">{when(change.at)}</span>
          <button type="button" className="wbd-btn" disabled={change.isReverted} onClick={() => revert(change.id)}>
            {change.isReverted ? 'Reverted' : 'Revert'}
          </button>
        </div>
      ))}
    </Dialog>
  );
}
