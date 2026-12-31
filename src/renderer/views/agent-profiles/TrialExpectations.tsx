// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What must be true at the end of a case, one line for each: a command that passes, a text that is there or not, or a
// reviewer's judgement.
import type { ReactElement } from 'react';
import { TRIAL_EXPECTATIONS_MAX, TRIAL_MINUTES_MAX, TRIAL_TEXT_MAX, type TrialExpectation } from '../../../../shared/src/agent-trials';
import { CHECK_KINDS, TRIAL_WORDS, blankExpectation, checkKindOf } from '../../../../shared/src/agents-away-trials';
import { useValue } from '../../state/useStore';
import { agentsData } from './agents-view-state';

type Change = (next: TrialExpectation) => void;

function CommandFields({ expected, change }: Readonly<{ expected: Extract<TrialExpectation, { kind: 'command' }>; change: Change }>): ReactElement {
  return (
    <>
      <input className="settings-input agp-mono" aria-label={TRIAL_WORDS.command} placeholder={TRIAL_WORDS.commandPlaceholder} maxLength={TRIAL_TEXT_MAX} value={expected.command} onChange={(event) => change({ ...expected, command: event.target.value })} />
      <label className="agp-check">
        {TRIAL_WORDS.atMost}
        <input className="settings-input agp-minutes" type="number" min={1} max={TRIAL_MINUTES_MAX} value={expected.minutes} onChange={(event) => change({ ...expected, minutes: Number(event.target.value) })} />
        {TRIAL_WORDS.minutes}
      </label>
    </>
  );
}

function TextFields({ expected, change }: Readonly<{ expected: Extract<TrialExpectation, { kind: 'present' | 'absent' }>; change: Change }>): ReactElement {
  return (
    <>
      <input className="settings-input" aria-label={TRIAL_WORDS.text} placeholder={TRIAL_WORDS.textPlaceholder} maxLength={TRIAL_TEXT_MAX} value={expected.text} onChange={(event) => change({ ...expected, text: event.target.value })} />
      <input className="settings-input agp-mono" aria-label={TRIAL_WORDS.file} placeholder={TRIAL_WORDS.filePlaceholder} value={expected.file} onChange={(event) => change({ ...expected, file: event.target.value })} />
    </>
  );
}

function ReviewFields({ expected, change }: Readonly<{ expected: Extract<TrialExpectation, { kind: 'review' }>; change: Change }>): ReactElement {
  const agents = useValue(agentsData).rows.filter((row) => row.status === 'active' && row.approved);
  return (
    <>
      <input className="settings-input" aria-label={TRIAL_WORDS.criteria} placeholder={TRIAL_WORDS.criteria} maxLength={TRIAL_TEXT_MAX} value={expected.criteria} onChange={(event) => change({ ...expected, criteria: event.target.value })} />
      <label className="agp-check">
        {TRIAL_WORDS.judgedBy}
        <select className="settings-select" value={expected.reviewerId} onChange={(event) => change({ ...expected, reviewerId: event.target.value })}>
          <option value="">{TRIAL_WORDS.ownCli}</option>
          {agents.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function Fields({ expected, change }: Readonly<{ expected: TrialExpectation; change: Change }>): ReactElement {
  if (expected.kind === 'command') return <CommandFields expected={expected} change={change} />;
  if (expected.kind === 'review') return <ReviewFields expected={expected} change={change} />;
  return <TextFields expected={expected} change={change} />;
}

export function TrialExpectations({ list, onChange }: Readonly<{ list: readonly TrialExpectation[]; onChange: (list: TrialExpectation[]) => void }>): ReactElement {
  return (
    <>
      <span className="agp-dim">{TRIAL_WORDS.atTheEnd}</span>
      {list.map((expected, index) => (
        // The lines have no id of their own, and are only added and removed.
        <div key={`${index}:${expected.kind}`} className="agp-expectation">
          <div className="agp-form-row">
            <select className="settings-select" aria-label={TRIAL_WORDS.whatIsChecked} value={expected.kind} onChange={(event) => onChange(list.with(index, blankExpectation(checkKindOf(event.target.value))))}>
              {CHECK_KINDS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {list.length > 1 ? (
              <button type="button" className="ws-btn ws-btn--sm" onClick={() => onChange(list.filter((_, other) => other !== index))}>
                Remove
              </button>
            ) : null}
          </div>
          <Fields expected={expected} change={(next) => onChange(list.with(index, next))} />
        </div>
      ))}
      {list.length < TRIAL_EXPECTATIONS_MAX ? (
        <button type="button" className="agp-link" onClick={() => onChange([...list, blankExpectation('present')])}>
          {TRIAL_WORDS.addCheck}
        </button>
      ) : null}
    </>
  );
}
