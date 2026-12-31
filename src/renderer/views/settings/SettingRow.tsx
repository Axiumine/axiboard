// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A setting drawn by the section it is in: its name, what it does, how its last change went, and its control.
import * as React from 'react';
import type { FieldState } from './field-state';
import { FieldNote } from './FieldNote';

interface SettingRowProps {
  /** The setting. */
  name: string;
  label: string;
  help: string;
  fields: FieldState;
  note?: string | null;
  problem?: string | null;
  wide?: boolean;
  children: React.ReactNode;
}

/** `note` is what there is to know on this computer, and `problem` what keeps it from working. */
export function SettingRow({ name, label, help, fields, note, problem, wide = false, children }: Readonly<SettingRowProps>): React.ReactElement {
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

interface SwitchProps {
  label: string;
  isOn: boolean;
  isDisabled?: boolean;
  change: (isOn: boolean) => void;
}

export function Switch({ label, isOn, isDisabled = false, change }: Readonly<SwitchProps>): React.ReactElement {
  return (
    <label className="settings-toggle">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={isOn}
        disabled={isDisabled}
        onChange={(event) => {
          change(event.target.checked);
        }}
      />
      <span className="settings-toggle-slider"></span>
    </label>
  );
}
