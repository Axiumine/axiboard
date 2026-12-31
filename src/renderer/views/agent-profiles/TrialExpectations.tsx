// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What must be true at the end of a case, one line for each: a command that passes, a text that is there or not, or a
// reviewer's judgement.
import type { ReactElement } from 'react';
import { TRIAL_EXPECTATIONS_MAX, TRIAL_MINUTES_DEFAULT, TRIAL_MINUTES_MAX, TRIAL_TEXT_MAX, type TrialExpectation } from '../../../../shared/src/agent-trials';
import { useValue } from '../../state/useStore';
import { agentsData } from './agents-view-state';

type Kind = TrialExpectation['kind'];

const KINDS: readonly { value: Kind; label: string }[] = [
  { value: 'command', label: 'A command passes' },
  { value: 'present', label: 'A text is there' },
  { value: 'absent', label: 'A text is not there' },
  { value: 'review', label: 'A reviewer agrees' },
];

function blankOf(kind: Kind): TrialExpectation {
  if (kind === 'command') return { kind, command: '', minutes: TRIAL_MINUTES_DEFAULT };
  if (kind === 'review') return { kind, criteria: '', reviewerId: '' };
  return { kind, text: '', file: '' };
}

const kindOf = (value: string): Kind => KINDS.find((kind) => kind.value === value)?.value ?? 'command';

type Change = (next: TrialExpectation) => void;

function CommandFields({ expected, change }: Readonly<{ expected: Extract<TrialExpectation, { kind: 'command' }>; change: Change }>): ReactElement {
  return (
    <>
      <input className="settings-input agp-mono" aria-label="Command" placeholder="The command, with its install step: it runs in a fresh copy" maxLength={TRIAL_TEXT_MAX} value={expected.command} onChange={(event) => change({ ...expected, command: event.target.value })} />
      <label className="agp-check">
        At most
        <input className="settings-input agp-minutes" type="number" min={1} max={TRIAL_MINUTES_MAX} value={expected.minutes} onChange={(event) => change({ ...expected, minutes: Number(event.target.value) })} />
        minutes
      </label>
    </>
  );
}

function TextFields({ expected, change }: Readonly<{ expected: Extract<TrialExpectation, { kind: 'present' | 'absent' }>; change: Change }>): ReactElement {
  return (
    <>
      <input className="settings-input" aria-label="Text" placeholder="The text" maxLength={TRIAL_TEXT_MAX} value={expected.text} onChange={(event) => change({ ...expected, text: event.target.value })} />
      <input className="settings-input agp-mono" aria-label="File" placeholder="In this file (empty: in the changes and the answer)" value={expected.file} onChange={(event) => change({ ...expected, file: event.target.value })} />
    </>
  );
}

function ReviewFields({ expected, change }: Readonly<{ expected: Extract<TrialExpectation, { kind: 'review' }>; change: Change }>): ReactElement {
  const agents = useValue(agentsData).rows.filter((row) => row.status === 'active' && row.approved);
  return (
    <>
      <input className="settings-input" aria-label="What the reviewer judges" placeholder="What the reviewer judges" maxLength={TRIAL_TEXT_MAX} value={expected.criteria} onChange={(event) => change({ ...expected, criteria: event.target.value })} />
      <label className="agp-check">
        Judged by
        <select className="settings-select" value={expected.reviewerId} onChange={(event) => change({ ...expected, reviewerId: event.target.value })}>
          <option value="">The agent’s own CLI, without its instructions</option>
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
      <span className="agp-dim">At the end</span>
      {list.map((expected, index) => (
        // The lines have no id of their own, and are only added and removed.
        <div key={`${index}:${expected.kind}`} className="agp-expectation">
          <div className="agp-form-row">
            <select className="settings-select" aria-label="What is checked" value={expected.kind} onChange={(event) => onChange(list.with(index, blankOf(kindOf(event.target.value))))}>
              {KINDS.map(({ value, label }) => (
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
        <button type="button" className="agp-link" onClick={() => onChange([...list, blankOf('present')])}>
          Add another check
        </button>
      ) : null}
    </>
  );
}
