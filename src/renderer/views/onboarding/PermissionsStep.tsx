// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second step: what Claude may do without asking, which is the permission mode of Settings › CLIs. Only Continue saves
// it. A mode is suggested at the first start alone: who opens the steps again finds what they have, which may be no mode.
import * as React from 'react';
import type { InstallationRow } from '../../../../shared/src/installation';
import { BYPASS_MODE, PERMISSION_KEY as KEY, STEP_WORDS, SUGGESTED_MODE, claudeNote, modeName, permissionNow, stepChoices } from '../../../../shared/src/permission-choice';
import type { ModeChoice, PermissionMode as Mode } from '../../../../shared/src/permission-choice';
import { FieldNote } from '../settings/FieldNote';
import type { StepSettings } from './step-settings';
import { StepPage } from './StepPage';
import type { StepState } from './StepPage';

export interface PermissionsState extends StepState {
  choices: readonly ModeChoice[];
  /** Undefined when none is selected. */
  picked: Mode | undefined;
  pick: (mode: Mode) => void;
  /** What there is to know of the Claude Code of this computer. */
  note: string;
}

export function usePermissions({ values, fields, set }: StepSettings, claude: InstallationRow | undefined, isFirstTime: boolean): PermissionsState {
  const [chosen, pick] = React.useState<Mode>();
  const note = claudeNote(claude);
  const { current, isToChoose, picked } = permissionNow({ saved: values[KEY], chosen, isFirstTime, note });
  const [choices] = React.useState(() => stepChoices(isToChoose ? undefined : current));
  const saving = React.useSyncExternalStore(fields.subscribe, () => fields.noteOf(KEY));
  return {
    choices,
    picked,
    pick,
    note,
    line: saving?.error ? STEP_WORDS.notSaved : modeName(current),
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
        {value === SUGGESTED_MODE ? <span className="inst-copy">{STEP_WORDS.suggested}</span> : null}
        <span className="settings-description">{desc}</span>
      </span>
    </label>
  );
}

export function PermissionsStep({ permissions, settings }: Readonly<{ permissions: PermissionsState; settings: StepSettings }>): React.ReactElement {
  const { choices, picked, pick, note } = permissions;
  return (
    <StepPage title={STEP_WORDS.title} text={STEP_WORDS.text}>
      {note ? <div className="settings-notice">{note}</div> : null}
      <div role="radiogroup" aria-label="Permission mode">
        {choices.map((choice) => (
          <ModeRow key={choice.value} choice={choice} isPicked={choice.value === picked} pick={pick} />
        ))}
      </div>
      {picked === BYPASS_MODE ? (
        <div className="settings-notice" role="alert">
          <strong>{STEP_WORDS.warningTitle}</strong> {STEP_WORDS.warningText}
        </div>
      ) : null}
      <div className="settings-description">
        {STEP_WORDS.foot}
        <FieldNote fields={settings.fields} slot={KEY} />
      </div>
    </StepPage>
  );
}
