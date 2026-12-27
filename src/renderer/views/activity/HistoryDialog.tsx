// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Download the history…": which parts of the history to write and for which period; then the file is asked for and written, and the
// dialog says where it is, with a button to show it in the file manager.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { HISTORY_SECTIONS } from '../../../../shared/src/activity-text';
import type { ActivitySettings, HistorySection } from '../../../../shared/src/activity-types';
import { DialogFrame, ErrorLine, openDialog } from '../factory/dialog';
import { errorText } from './api';
import { HISTORY_PERIODS, rangeReversed, unavailable } from './history-request';
import type { HistoryChoice } from './history-request';
import { useActivitySettings } from './use-activity-settings';
import { useHistoryDownload } from './use-history-download';

function Sections({ choice, settings, onChange }: Readonly<{ choice: HistoryChoice; settings: ActivitySettings | null; onChange: (ticked: Set<HistorySection>) => void }>): ReactElement {
  const toggle = (id: HistorySection): void => {
    const next = new Set(choice.ticked);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };
  return (
    <fieldset className="ac-history-sections">
      <legend>
        What to write{' '}
        <span className="ac-history-all">
          <button type="button" className="ac-link" onClick={() => onChange(new Set(HISTORY_SECTIONS.map((one) => one.id)))}>
            Select all
          </button>{' '}
          ·{' '}
          <button type="button" className="ac-link" onClick={() => onChange(new Set())}>
            Select none
          </button>
        </span>
      </legend>
      {HISTORY_SECTIONS.map(({ id, label, hint }) => {
        const reason = unavailable(id, settings);
        return (
          <label key={id} className={`ac-history-section${reason === null ? '' : ' is-off'}`}>
            <input type="checkbox" checked={reason === null && choice.ticked.has(id)} disabled={reason !== null} onChange={() => toggle(id)} />
            <span>
              <b>{label}</b>
              <span>{hint}</span>
              {reason === null ? null : <span className="ac-reason">{reason}</span>}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

function PeriodChoice({ choice, onChange }: Readonly<{ choice: HistoryChoice; onChange: (next: Partial<HistoryChoice>) => void }>): ReactElement {
  const reversed = choice.period === 'range' && rangeReversed(choice.from, choice.to);
  return (
    <fieldset className="ac-history-period">
      <legend>Period</legend>
      {HISTORY_PERIODS.map((one) => (
        <label key={one.period} className="ws-check">
          <input type="radio" name="ac-history-period" checked={choice.period === one.period} onChange={() => onChange({ period: one.period })} />
          {one.label}
        </label>
      ))}
      {choice.period === 'range' ? (
        <div className="ac-history-dates">
          <input type="date" className="ws-input" aria-label="From" value={choice.from} onChange={(event) => onChange({ from: event.currentTarget.value })} />
          <span>to</span>
          <input type="date" className="ws-input" aria-label="To" value={choice.to} onChange={(event) => onChange({ to: event.currentTarget.value })} />
          {reversed ? <span className="ac-error">The first day is after the last.</span> : null}
        </div>
      ) : null}
    </fieldset>
  );
}

function Done({ saved, error, onClose, onError }: Readonly<{ saved: string; error: string | null; onClose: () => void; onError: (error: string) => void }>): ReactElement {
  const reveal = (): void => {
    window.api.revealFile(saved).catch((cause: unknown) => onError(errorText(cause)));
  };
  return (
    <div className="ac-history-done">
      <p className="ac-history-saved">
        The history is saved in{' '}
        <span className="mono" title={saved}>
          {saved}
        </span>
      </p>
      <ErrorLine error={error} />
      <div className="new-session-actions">
        <span className="ws-flex"></span>
        <button type="button" className="new-session-cancel-btn" onClick={onClose}>
          Close
        </button>
        <button type="button" className="new-session-start-btn" onClick={reveal}>
          Show in the folder
        </button>
      </div>
    </div>
  );
}

function HistoryDialog({ projectId, onClose }: Readonly<{ projectId: string; onClose: () => void }>): ReactElement {
  const { settings } = useActivitySettings(projectId);
  const [choice, setChoice] = useState<HistoryChoice>({ ticked: new Set(HISTORY_SECTIONS.map((one) => one.id)), period: 'all', from: '', to: '' });
  const { phase, error, setError, ready, download } = useHistoryDownload(projectId, choice, settings);
  return (
    <DialogFrame
      title="Download the history"
      onClose={onClose}
      onSubmit={() => {
        void download();
      }}
    >
      {phase.name === 'done' ? (
        <Done saved={phase.saved} error={error} onClose={onClose} onError={setError} />
      ) : (
        <>
          <fieldset className="ac-history" disabled={phase.name === 'running'}>
            <Sections choice={choice} settings={settings} onChange={(ticked) => setChoice((before) => ({ ...before, ticked }))} />
            <PeriodChoice choice={choice} onChange={(next) => setChoice((before) => ({ ...before, ...next }))} />
          </fieldset>
          {phase.name === 'running' ? (
            <div className="ac-note" role="status">
              Writing the history... You are asked where to save it.
            </div>
          ) : null}
          <ErrorLine error={error} />
          <div className="new-session-actions">
            <span className="ws-flex"></span>
            <button type="button" className="new-session-cancel-btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="new-session-start-btn"
              disabled={!ready}
              onClick={() => {
                void download();
              }}
            >
              Download
            </button>
          </div>
        </>
      )}
    </DialogFrame>
  );
}

/** Opens the dialog over the page. */
export function showHistoryDialog(projectId: string): void {
  openDialog((close) => <HistoryDialog projectId={projectId} onClose={close} />);
}
