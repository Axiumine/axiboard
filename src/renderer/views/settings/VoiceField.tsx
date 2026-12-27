// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One setting of Settings › Voice, as the catalog has it (settings-voice.ts), and its switch.
import * as React from 'react';
import { VOICE_FIELDS } from '../../../../shared/src/settings-voice';
import { present } from '../../../common/present';
import type { FieldState } from './field-state';
import { FieldNote } from './FieldNote';

export const fieldOf = (key: string) =>
  present(
    VOICE_FIELDS.find((field) => field.key === key),
    key,
  );

interface VoiceFieldProps {
  name: string;
  fields: FieldState;
  note?: string | null;
  problem?: string | null;
  wide?: boolean;
  children: React.ReactNode;
}

/** A setting of the catalog; `note` is what there is to know on this computer, and `problem` what keeps it from working. */
export function VoiceField({ name, fields, note, problem, wide = false, children }: Readonly<VoiceFieldProps>): React.ReactElement {
  const { label, help } = fieldOf(name);
  return (
    <div className={`settings-field${wide ? ' settings-field-wide' : ''}`}>
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        <FieldNote fields={fields} slot={name} />
        <div className="settings-description">{help}</div>
        {note ? <div className="settings-description">{note}</div> : null}
        {problem ? <div className="settings-notice">{problem}</div> : null}
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

interface VoiceSwitchProps {
  name: string;
  fields: FieldState;
  isOn: boolean;
  isDisabled?: boolean;
  problem?: string | null;
  save: (key: string, value: boolean) => void;
}

export function VoiceSwitch({ name, fields, isOn, isDisabled = false, problem = null, save }: Readonly<VoiceSwitchProps>): React.ReactElement {
  return (
    <VoiceField name={name} fields={fields} problem={problem}>
      <label className="settings-toggle">
        <input
          type="checkbox"
          role="switch"
          aria-label={fieldOf(name).label}
          checked={isOn}
          disabled={isDisabled}
          onChange={(event) => {
            save(name, event.target.checked);
          }}
        />
        <span className="settings-toggle-slider"></span>
      </label>
    </VoiceField>
  );
}
