// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Delete old data…": how old, and which parts, with how much there is of each before it is deleted. Then it says what was deleted,
// and offers to compact the database when enough of it is empty.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { OLD_DATA_AGES, OLD_DATA_PARTS, OLD_DATA_WARNING, USUAL_AGE, compactedText, deletedText, oldPartText } from '../../../../shared/src/maintenance-text';
import type { OldData, OldDataDeleted, OldDataPart } from '../../../../shared/src/maintenance-types';
import { OLD_PARTS, dayMonthsAgo, newestDay } from '../../../../shared/src/old-data';
import { showHistoryDialog } from '../activity/HistoryDialog';
import { DialogFrame, ErrorLine, openDialog } from '../factory/dialog';
import { deleteOldData, readProjectData } from './api';

const OWN_DAY = 'day';

interface Counted {
  day: string;
  old: OldData | null;
  error: string | null;
}

/** What there is from before a day; null while it is counted. */
function useOldData(projectId: string, day: string): Counted | null {
  const [counted, setCounted] = useState<Counted | null>(null);
  useEffect(() => {
    let isWanted = true;
    void readProjectData(projectId, day).then((answer) => {
      if (isWanted) setCounted('error' in answer ? { day, old: null, error: answer.error } : { day, old: answer.old, error: null });
    });
    return () => {
      isWanted = false;
    };
  }, [projectId, day]);
  return counted?.day === day ? counted : null;
}

function AgeChoice({ now, age, day, onAge, onDay }: Readonly<{ now: Date; age: string; day: string; onAge: (age: string) => void; onDay: (day: string) => void }>): ReactElement {
  return (
    <fieldset className="ac-history-period">
      <legend>Older than</legend>
      <div className="ac-old-age">
        <select
          className="ws-input"
          aria-label="Older than"
          value={age}
          onChange={(event) => {
            onAge(event.currentTarget.value);
          }}
        >
          {OLD_DATA_AGES.map(({ months, label }) => (
            <option key={months} value={String(months)}>
              {label}
            </option>
          ))}
          <option value={OWN_DAY}>A day…</option>
        </select>
        <span>before</span>
        <input
          type="date"
          className="ws-input"
          aria-label="Before"
          value={day}
          max={newestDay(now)}
          disabled={age !== OWN_DAY}
          onChange={(event) => {
            onDay(event.currentTarget.value);
          }}
        />
      </div>
    </fieldset>
  );
}

function PartChoice({ old, ticked, onToggle }: Readonly<{ old: OldData | null; ticked: ReadonlySet<OldDataPart>; onToggle: (part: OldDataPart) => void }>): ReactElement {
  return (
    <fieldset className="ac-history-sections">
      <legend>What to delete</legend>
      {OLD_DATA_PARTS.map(({ part, label, hint }) => {
        const count = old && oldPartText(part, old);
        return (
          <label key={part} className={`ac-history-section${count === '' ? ' is-off' : ''}`}>
            <input
              type="checkbox"
              checked={ticked.has(part) && count !== ''}
              disabled={count === ''}
              onChange={() => {
                onToggle(part);
              }}
            />
            <span>
              <b>
                {label}: {count === null ? 'counting…' : count || 'nothing that old'}
              </b>
              <span>{hint}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** What was deleted, and the way to give the room back to the disk. */
function Done({ answer, onClose }: Readonly<{ answer: OldDataDeleted; onClose: () => void }>): ReactElement {
  const [compacting, setCompacting] = useState<'no' | 'now' | 'done'>('no');
  const [said, setSaid] = useState('');
  const compact = async (): Promise<void> => {
    setCompacting('now');
    const result = await window.api.compactDatabase();
    setSaid('error' in result ? `The database was not compacted. ${result.error}` : compactedText(result));
    setCompacting('done');
  };
  return (
    <>
      <p className="ac-history-saved" role="status">
        {deletedText(answer.deleted)} {said}
      </p>
      <div className="new-session-actions">
        <span className="ws-flex"></span>
        <button type="button" className="new-session-cancel-btn" onClick={onClose}>
          Close
        </button>
        {answer.canCompact && compacting !== 'done' ? (
          <button
            type="button"
            className="new-session-start-btn"
            disabled={compacting === 'now'}
            onClick={() => {
              void compact();
            }}
          >
            {compacting === 'now' ? 'Compacting…' : 'Compact the database'}
          </button>
        ) : null}
      </div>
    </>
  );
}

/** The choices of the dialog, and the deletion. */
function useDeletion(projectId: string) {
  const [now] = useState(() => new Date());
  const [age, setAge] = useState(String(USUAL_AGE));
  const [ownDay, setOwnDay] = useState(() => dayMonthsAgo(USUAL_AGE, now));
  const [ticked, setTicked] = useState<ReadonlySet<OldDataPart>>(() => new Set(OLD_PARTS));
  const [step, setStep] = useState<{ busy: boolean; error: string | null; answer: OldDataDeleted | null }>({ busy: false, error: null, answer: null });
  const day = age === OWN_DAY ? ownDay : dayMonthsAgo(Number(age), now);
  const counted = useOldData(projectId, day);
  const old = counted?.old ?? null;
  const parts = OLD_PARTS.filter((part) => old !== null && ticked.has(part) && oldPartText(part, old) !== '');
  const isReady = !step.busy && parts.length > 0;
  const toggle = (part: OldDataPart): void => {
    setTicked((before) => new Set(before.has(part) ? [...before].filter((one) => one !== part) : [...before, part]));
  };
  const run = async (): Promise<void> => {
    if (!isReady) return;
    setStep({ busy: true, error: null, answer: null });
    const answer = await deleteOldData(projectId, day, parts);
    setStep('error' in answer ? { busy: false, error: answer.error, answer: null } : { busy: false, error: null, answer });
  };
  return { now, age, setAge, day, setOwnDay, ticked, toggle, old, isReady, run, busy: step.busy, answer: step.answer, error: step.error ?? counted?.error ?? null };
}

function OldDataDialog({ projectId, onClose }: Readonly<{ projectId: string; onClose: () => void }>): ReactElement {
  const { now, age, setAge, day, setOwnDay, ticked, toggle, old, isReady, run, busy, answer, error } = useDeletion(projectId);
  // In its place, not over it: the keys that confirm one dialog would confirm the other too.
  const downloadFirst = (): void => {
    onClose();
    showHistoryDialog(projectId);
  };
  const submit = (): void => {
    void run();
  };
  return (
    <DialogFrame title="Delete old data" onClose={onClose} onSubmit={submit}>
      {answer ? (
        <Done answer={answer} onClose={onClose} />
      ) : (
        <>
          <fieldset className="ac-history" disabled={busy}>
            <AgeChoice now={now} age={age} day={day} onAge={setAge} onDay={setOwnDay} />
            <PartChoice old={old} ticked={ticked} onToggle={toggle} />
          </fieldset>
          <div className="ac-note">
            {OLD_DATA_WARNING}{' '}
            <button type="button" className="ac-link" onClick={downloadFirst}>
              Download the history first…
            </button>
          </div>
          <ErrorLine error={error} />
          <div className="new-session-actions">
            <span className="ws-flex"></span>
            <button type="button" className="new-session-cancel-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="new-session-start-btn ac-old-delete" disabled={!isReady} onClick={submit}>
              {busy ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </>
      )}
    </DialogFrame>
  );
}

/** Opens the dialog over the page. */
export function showOldDataDialog(projectId: string): void {
  openDialog((close) => <OldDataDialog projectId={projectId} onClose={close} />);
}
