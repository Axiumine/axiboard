// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One setting of Settings › Voice, as the catalog has it (settings-voice.ts), and its switch.
import * as React from 'react';
import { VOICE_FIELDS } from '../../../../shared/src/settings-voice';
import { present } from '../../../common/present';
import type { FieldState } from './field-state';
import { SettingRow, Switch } from './SettingRow';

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
export function VoiceField({ name, ...row }: Readonly<VoiceFieldProps>): React.ReactElement {
  const { label, help } = fieldOf(name);
  return <SettingRow name={name} label={label} help={help} {...row} />;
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
      <Switch
        label={fieldOf(name).label}
        isOn={isOn}
        isDisabled={isDisabled}
        change={(value) => {
          save(name, value);
        }}
      />
    </VoiceField>
  );
}
