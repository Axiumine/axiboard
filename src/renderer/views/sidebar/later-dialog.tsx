// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Later…": until when a session is set aside, why, and whether it is stopped
// too. Unless the box is ticked it goes on: only the lists change.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { resolveSnoozePresets, toLocalInputValue } from '../../../../shared/src/snooze';
import { laterOf } from '../../state/session-later';
import { FormDialog } from '../../ui/FormDialog';
import { alertOnTarget } from '../../ui/overlay-target';
import { openInBody } from '../dialogs/open-in-body';

const MAX_NOTE = 200;

interface Choice {
  /** As the date field has it: local time, to the minute. */
  until: string;
  note: string;
  stops: boolean;
}

const inField = (time: string): string => toLocalInputValue(new Date(time));

const tomorrowMorning = (): string =>
  resolveSnoozePresets()
    .filter(({ id }) => id === 'tomorrow')
    .map(({ snoozedUntil }) => inField(snoozedUntil))
    .join('');

/** What the dialog opens on: what it was set aside with, else tomorrow morning. */
function firstChoice(sessionId: string): Choice {
  const before = laterOf(sessionId);
  return before ? { until: inField(before.until), note: before.note, stops: false } : { until: tomorrowMorning(), note: '', stops: false };
}

function When({ until, onChange }: Readonly<{ until: string; onChange: (until: string) => void }>): ReactElement {
  const [now] = useState(() => new Date());
  return (
    <div className="gg-field">
      <span className="gg-field-label">Comes back</span>
      <div className="later-presets">
        {resolveSnoozePresets(now).map(({ id, label, whenLabel, snoozedUntil }) => {
          const value = inField(snoozedUntil);
          return (
            <button
              key={id}
              type="button"
              className="later-preset"
              title={whenLabel}
              aria-pressed={value === until}
              onClick={() => {
                onChange(value);
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
      <input
        type="datetime-local"
        className="gg-field-input"
        aria-label="Date and time"
        min={toLocalInputValue(now)}
        value={until}
        onChange={(e) => {
          onChange(e.currentTarget.value);
        }}
      />
    </div>
  );
}

async function setAside(sessionId: string, { until, note }: Choice): Promise<void> {
  const at = new Date(until);
  if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) throw new Error('Pick a time in the future.');
  const answer = await window.api.setSessionLater(sessionId, { until: at.toISOString(), note });
  if ('error' in answer) throw new Error(answer.error);
}

/** It is set aside already: what went wrong with the stop is told apart. */
async function stop(sessionId: string): Promise<void> {
  const stopped = await window.api.stopSession(sessionId);
  if (stopped?.error) alertOnTarget(stopped.error);
}

function LaterDialog({ sessionId, isRunning, onClose }: Readonly<{ sessionId: string; isRunning: boolean; onClose: () => void }>): ReactElement {
  const [choice, setChoice] = useState(() => firstChoice(sessionId));
  const change = (next: Partial<Choice>): void => {
    setChoice((before) => ({ ...before, ...next }));
  };
  const submit = async (): Promise<void> => {
    await setAside(sessionId, choice);
    onClose();
    if (choice.stops) await stop(sessionId);
  };
  return (
    <FormDialog title="Set aside until later" primaryLabel="Set aside" className="later-dialog" focusSelector=".later-note" onSubmit={submit} onCancel={onClose}>
      <div className="add-project-hint">The session leaves the lists and waits under “Later”. It comes back sooner if it asks you something.</div>
      <When
        until={choice.until}
        onChange={(until) => {
          change({ until });
        }}
      />
      <label className="gg-field">
        <span className="gg-field-label">Why (optional)</span>
        <input
          type="text"
          className="gg-field-input later-note"
          maxLength={MAX_NOTE}
          value={choice.note}
          onChange={(e) => {
            change({ note: e.currentTarget.value });
          }}
        />
      </label>
      {isRunning ? (
        <div className="gg-field-checkbox">
          <label>
            <input
              type="checkbox"
              checked={choice.stops}
              onChange={(e) => {
                change({ stops: e.currentTarget.checked });
              }}
            />
            Stop the session too
          </label>
        </div>
      ) : null}
    </FormDialog>
  );
}

export function showLaterDialog(sessionId: string, isRunning: boolean): void {
  openInBody((close) => <LaterDialog sessionId={sessionId} isRunning={isRunning} onClose={close} />);
}
