// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session changed in Axiboard with its tools: when, what, the values
// before and after, and Undo for what can still be undone. The main process
// writes the words and says why an undo is refused.
import type { ReactElement } from 'react';
import type { SessionChangeRow } from '../../../common/ipc/session-changes-api';
import { FormDialog } from '../../ui/FormDialog';
import { mountIsland, unmountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { useSessionChanges } from './useSessionChanges';

function Values({ sign, kind, lines }: Readonly<{ sign: string; kind: string; lines: string[] }>): ReactElement {
  return (
    <>
      {lines.map((line) => (
        <div key={line} className={`agent-setup-line agent-setup-line--${kind}`}>
          <span className="agent-setup-sign">{sign}</span>
          <span className="agent-setup-text">{line}</span>
        </div>
      ))}
    </>
  );
}

function Change({ row, refusal, busy, onUndo }: Readonly<{ row: SessionChangeRow; refusal: string | null; busy: boolean; onUndo: () => void }>): ReactElement {
  return (
    <section className="agent-setup-file">
      <div className="agent-setup-head">
        <span className="agent-setup-path" title={row.what}>
          {row.what}
        </span>
        <span className="agent-setup-status">{new Date(row.at).toLocaleString()}</span>
        {row.undoneAt === null ? null : <span className="agent-setup-status">Undone</span>}
        {row.canUndo ? (
          <button type="button" className="ws-btn ws-btn--sm" disabled={busy} onClick={onUndo}>
            Undo
          </button>
        ) : null}
      </div>
      <Values sign="-" kind="removed" lines={row.before} />
      <Values sign="+" kind="added" lines={row.after} />
      {refusal === null ? null : (
        <div className="agent-setup-note" role="alert">
          {refusal}
        </div>
      )}
    </section>
  );
}

function SessionChangesDialog({ sessionId, title, onClose }: Readonly<{ sessionId: string; title: string; onClose: () => void }>): ReactElement | null {
  const { rows, busy, refusal, undo } = useSessionChanges(sessionId);
  if (!rows) return null;
  return (
    <FormDialog title="Changes it made" className="agent-setup-dialog" primaryLabel="Close" singleButton onSubmit={onClose} onCancel={onClose}>
      <div className="agent-setup-project">{title}</div>
      <div className="agent-setup-list">
        {rows.map((row) => (
          <Change
            key={row.id}
            row={row}
            busy={busy}
            refusal={refusal?.id === row.id ? refusal.why : null}
            onUndo={() => {
              void undo(row.id);
            }}
          />
        ))}
      </div>
    </FormDialog>
  );
}

/** Opens the dialog of a session's changes. */
export function showSessionChanges(sessionId: string, title: string): void {
  const host = document.createElement('div');
  host.hidden = true;
  appendToPageBody(host);
  const close = (): void => {
    unmountIsland(host, { sync: true });
    host.remove();
  };
  mountIsland(host, <SessionChangesDialog sessionId={sessionId} title={title} onClose={close} />, { sync: true });
}
