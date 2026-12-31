// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes on with nobody there: the branches the night left to review, what waits for tonight, the sessions that wait,
// and what the last morning summary said. Each row can be opened or taken back.
import { useEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { MorningRow, NightItemView, WaitView } from '../../../common/ipc/agents-unattended-api';
import { openInApp } from '../../app/shell/open-in-app';
import { FormDialog } from '../../ui/FormDialog';
import { changing } from '../agent-profiles/agent-changes';
import { nightWindow, whenText } from './night-window';
import { useUnattended } from './use-unattended';

function Row({ text, detail, children }: Readonly<{ text: string; detail: string; children?: ReactNode }>): ReactElement {
  return (
    <div className="agp-un-row">
      <span className="agp-un-text">
        {text}
        <span className="agp-dim">{detail}</span>
      </span>
      {children}
    </div>
  );
}

function Button({ label, onClick }: Readonly<{ label: string; onClick: () => void }>): ReactElement {
  return (
    <button type="button" className="add-project-cancel-btn" onClick={onClick}>
      {label}
    </button>
  );
}

function Section({ title, empty, rows }: Readonly<{ title: string; empty: string; rows: readonly ReactElement[] }>): ReactElement {
  return (
    <section className="agp-un-section">
      <div className="ws-card-title">{title}</div>
      {rows.length ? rows : <div className="agp-dim">{empty}</div>}
    </section>
  );
}

const open = (sessionId: string, close: () => void): void => {
  close();
  openInApp({ kind: 'session', sessionId });
};

const clockOf = (time: number): string => new Date(time).toTimeString().slice(0, 5);

/** A new start time for a queued item: the end keeps its clock time. */
function Start({ item }: Readonly<{ item: NightItemView }>): ReactElement {
  return (
    <input
      type="time"
      className="settings-input"
      aria-label={`Start of ${item.text}`}
      defaultValue={clockOf(item.startAt)}
      onBlur={(event) => {
        const from = event.target.value;
        if (from && from !== clockOf(item.startAt)) void changing(() => window.api.changeNightItem(item.id, nightWindow(from, clockOf(item.until), new Date())));
      }}
    />
  );
}

function NightRow({ item, close }: Readonly<{ item: NightItemView; close: () => void }>): ReactElement {
  const { id, text, agent, project, status, branch, detail, sessionId, startAt, until } = item;
  const when = status === 'queued' ? `starts ${whenText(startAt)}, not after ${whenText(until)}` : (branch ?? status);
  return (
    <Row text={text} detail={[agent, project, status === 'review' ? `branch ${when}` : when, detail].filter(Boolean).join(' · ')}>
      {status === 'queued' ? <Start item={item} /> : null}
      {status === 'queued' ? <Button label="Cancel" onClick={() => void changing(() => window.api.cancelNightItem(id))} /> : null}
      {sessionId ? <Button label="Open session" onClick={() => open(sessionId, close)} /> : null}
    </Row>
  );
}

function WaitRow({ wait, close }: Readonly<{ wait: WaitView; close: () => void }>): ReactElement {
  return (
    <Row text={wait.session} detail={`Waits ${wait.text}`}>
      <Button label="Open session" onClick={() => open(wait.sessionId, close)} />
      <Button label="Stop waiting" onClick={() => void changing(() => window.api.cancelSessionWait(wait.id))} />
    </Row>
  );
}

function useSummary(): MorningRow[] {
  const [rows, setRows] = useState<MorningRow[]>([]);
  useEffect(() => {
    window.api
      .getMorningSummary()
      .then(setRows)
      .catch(() => {});
  }, []);
  return rows;
}

const KINDS: Readonly<Record<MorningRow['kind'], string>> = { done: 'Done', stopped: 'Stopped', review: 'To review' };

export function UnattendedDialog({ onClose }: Readonly<{ onClose: () => void }>): ReactElement {
  const { waits, night } = useUnattended();
  const summary = useSummary();
  const nightRows = (wanted: (item: NightItemView) => boolean): ReactElement[] => night.filter(wanted).map((item) => <NightRow key={item.id} item={item} close={onClose} />);
  return (
    <FormDialog title="While you are away" className="agp-un-dialog" singleButton primaryLabel="Close" onSubmit={onClose} onCancel={onClose}>
      <Section title="Branches to review" empty="No branch waits for a review." rows={nightRows((item) => item.status === 'review')} />
      <Section title="Tonight" empty="Nothing is handed over." rows={nightRows((item) => item.status !== 'review' && item.status !== 'cancelled')} />
      <Section
        title="Sessions that wait"
        empty="No session waits."
        rows={waits.map((wait) => (
          <WaitRow key={wait.id} wait={wait} close={onClose} />
        ))}
      />
      <Section
        title="Since the last summary"
        empty="Nothing to tell."
        rows={summary.map((row) => (
          <Row key={`${row.kind}-${row.text}`} text={row.text} detail={KINDS[row.kind]}>
            {row.sessionId ? <Button label="Open session" onClick={() => open(row.sessionId ?? '', onClose)} /> : null}
          </Row>
        ))}
      />
    </FormDialog>
  );
}
