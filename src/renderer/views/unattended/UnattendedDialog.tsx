// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What goes on with nobody there: the branches the night left to review, what waits for tonight, the sessions that wait,
// and what the last morning summary said. Each row can be opened or taken back.
import { useEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { MorningRow, NightItemView, WaitView } from '../../../common/ipc/agents-unattended-api';
import { AWAY_WORDS, MORNING_KINDS, clockOf, nightDetail, nightWindow } from '../../../../shared/src/agents-away-unattended';
import { openInApp } from '../../app/shell/open-in-app';
import { FormDialog } from '../../ui/FormDialog';
import { changing } from '../agent-profiles/agent-changes';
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
  const { id, text, status, sessionId } = item;
  return (
    <Row text={text} detail={nightDetail(item)}>
      {status === 'queued' ? <Start item={item} /> : null}
      {status === 'queued' ? <Button label="Cancel" onClick={() => void changing(() => window.api.cancelNightItem(id))} /> : null}
      {sessionId ? <Button label={AWAY_WORDS.openSession} onClick={() => open(sessionId, close)} /> : null}
    </Row>
  );
}

function WaitRow({ wait, close }: Readonly<{ wait: WaitView; close: () => void }>): ReactElement {
  return (
    <Row text={wait.session} detail={`Waits ${wait.text}`}>
      <Button label={AWAY_WORDS.openSession} onClick={() => open(wait.sessionId, close)} />
      <Button label={AWAY_WORDS.stopWaiting} onClick={() => void changing(() => window.api.cancelSessionWait(wait.id))} />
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

export function UnattendedDialog({ onClose }: Readonly<{ onClose: () => void }>): ReactElement {
  const { waits, night } = useUnattended();
  const summary = useSummary();
  const nightRows = (wanted: (item: NightItemView) => boolean): ReactElement[] => night.filter(wanted).map((item) => <NightRow key={item.id} item={item} close={onClose} />);
  return (
    <FormDialog title={AWAY_WORDS.away} className="agp-un-dialog" singleButton primaryLabel="Close" onSubmit={onClose} onCancel={onClose}>
      <Section title={AWAY_WORDS.review} empty={AWAY_WORDS.noReview} rows={nightRows((item) => item.status === 'review')} />
      <Section title={AWAY_WORDS.tonight} empty={AWAY_WORDS.noTonight} rows={nightRows((item) => item.status !== 'review' && item.status !== 'cancelled')} />
      <Section
        title={AWAY_WORDS.waits}
        empty={AWAY_WORDS.noWaits}
        rows={waits.map((wait) => (
          <WaitRow key={wait.id} wait={wait} close={onClose} />
        ))}
      />
      <Section
        title={AWAY_WORDS.summary}
        empty={AWAY_WORDS.noSummary}
        rows={summary.map(({ kind, text, sessionId }) => (
          <Row key={`${kind}-${text}`} text={text} detail={MORNING_KINDS[kind]}>
            {sessionId ? <Button label={AWAY_WORDS.openSession} onClick={() => open(sessionId, onClose)} /> : null}
          </Row>
        ))}
      />
    </FormDialog>
  );
}
