// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fourth step: what Axiboard calls the user for. They are the settings of Settings › Notifications.
import * as React from 'react';
import { FIRST_STEPS } from '../../../../shared/src/first-steps';
import { ALERT_FIELDS } from '../../../../shared/src/settings-choices';
import type { AlertField } from '../../../../shared/src/settings-choices';
import { SettingRow, Switch } from '../settings/SettingRow';
import type { StepSettings } from './step-settings';
import { StepPage } from './StepPage';
import type { StepState } from './StepPage';

const valueOf = ({ values }: StepSettings, field: AlertField): unknown => values[field.key] ?? field.default;

export function alertsState(settings: StepSettings): StepState {
  const kinds = ALERT_FIELDS.filter(({ kind }) => kind === 'bool');
  const on = kinds.filter((field) => valueOf(settings, field) === true).length;
  return { line: on > 0 ? `${on} of ${kinds.length} on` : 'Off', isSet: true };
}

/** A number is saved when the user leaves it, and one that is not written changes nothing. */
function NumberOf({ field, settings }: Readonly<{ field: AlertField; settings: StepSettings }>): React.ReactElement {
  const { key, label, min, max } = field;
  const now = String(valueOf(settings, field));
  return (
    <input
      type="number"
      className="settings-input settings-input-compact"
      aria-label={label}
      min={min}
      max={max}
      defaultValue={now}
      onBlur={(event) => {
        const written = event.target.value.trim();
        if (written && written !== now) settings.set(key, Number(written));
      }}
    />
  );
}

export function NotificationsStep({ settings }: Readonly<{ settings: StepSettings }>): React.ReactElement {
  return (
    <StepPage {...FIRST_STEPS.notifications}>
      {ALERT_FIELDS.map((field) => (
        <SettingRow key={field.key} name={field.key} label={field.label} help={field.help} fields={settings.fields}>
          {field.kind === 'bool' ? (
            <Switch
              label={field.label}
              isOn={valueOf(settings, field) === true}
              change={(isOn) => {
                settings.set(field.key, isOn);
              }}
            />
          ) : (
            <NumberOf field={field} settings={settings} />
          )}
        </SettingRow>
      ))}
    </StepPage>
  );
}
