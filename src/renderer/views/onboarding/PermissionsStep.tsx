// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second step: what Claude may do without asking, which is the permission mode of Settings › CLIs. Only Continue saves
// it. A mode is suggested at the first start alone: who opens the steps again finds what they have, which may be no mode.
import * as React from 'react';
import type { InstallationRow } from '../../../../shared/src/installation';
import { NO_ASKING_MODE, choicesWith, FIRST_STEPS, isMode, nameOfMode, noteOn, SUGGESTED_MODE } from '../../../../shared/src/first-steps';
import type { Mode, ModeChoice } from '../../../../shared/src/first-steps';
import { FieldNote } from '../settings/FieldNote';
import type { StepSettings } from './step-settings';
import { StepPage } from './StepPage';
import type { StepState } from './StepPage';

const KEY = 'permissionMode';
const WORDS = FIRST_STEPS.permissions;

export interface PermissionsState extends StepState {
  choices: readonly ModeChoice[];
  /** Undefined when none is selected. */
  picked: Mode | undefined;
  pick: (mode: Mode) => void;
  /** What there is to know of the Claude Code of this computer. */
  note: string;
}

export function usePermissions({ values, fields, set }: StepSettings, claude: InstallationRow | undefined, isFirstTime: boolean): PermissionsState {
  const saved = isMode(values[KEY]) ? values[KEY] : undefined;
  /** Without one saved Claude Code's own setting holds. */
  const current = saved ?? null;
  const isToChoose = isFirstTime && saved === undefined;
  const [choices] = React.useState(() => choicesWith(isToChoose ? undefined : current));
  const [chosen, pick] = React.useState<Mode>();
  const saving = React.useSyncExternalStore(fields.subscribe, () => fields.noteOf(KEY));
  const note = noteOn(claude);
  const suggested = note ? undefined : SUGGESTED_MODE;
  const atFirst = isToChoose ? suggested : current;
  const picked = chosen === undefined ? atFirst : chosen;
  return {
    choices,
    picked,
    pick,
    note,
    line: saving?.error ? 'Not saved' : nameOfMode(current),
    isSet: !isToChoose,
    ...(picked !== undefined && {
      onContinue: () => {
        if (picked !== current) set(KEY, picked);
      },
    }),
  };
}

function ModeRow({ choice, isPicked, pick }: Readonly<{ choice: ModeChoice; isPicked: boolean; pick: PermissionsState['pick'] }>): React.ReactElement {
  const { value, label, desc } = choice;
  const about = React.useId();
  return (
    <label className="settings-field first-mode">
      <input
        type="radio"
        name="first-mode"
        aria-label={label}
        aria-describedby={about}
        checked={isPicked}
        onChange={() => {
          pick(value);
        }}
      />
      <span className="settings-field-info" id={about}>
        <span className="settings-label">{label}</span>
        {value === SUGGESTED_MODE ? <span className="inst-copy">suggested</span> : null}
        <span className="settings-description">{desc}</span>
      </span>
    </label>
  );
}

export function PermissionsStep({ permissions, settings }: Readonly<{ permissions: PermissionsState; settings: StepSettings }>): React.ReactElement {
  const { choices, picked, pick, note } = permissions;
  return (
    <StepPage title={WORDS.title} text={WORDS.text}>
      {note ? <div className="settings-notice">{note}</div> : null}
      <div role="radiogroup" aria-label="Permission mode">
        {choices.map((choice) => (
          <ModeRow key={choice.value} choice={choice} isPicked={choice.value === picked} pick={pick} />
        ))}
      </div>
      {picked === NO_ASKING_MODE ? (
        <div className="settings-notice" role="alert">
          <strong>{WORDS.bypass}</strong> {WORDS.bypassWhy}
        </div>
      ) : null}
      <div className="settings-description">
        {WORDS.more}
        <FieldNote fields={settings.fields} slot={KEY} />
      </div>
    </StepPage>
  );
}
