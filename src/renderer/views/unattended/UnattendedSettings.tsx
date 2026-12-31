// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs & sessions: the quota reserve with its hours, the morning summary, and what goes on while you are
// away. Each value is saved as it is changed, on this computer.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { UnattendedSettings } from '../../../common/ipc/agents-unattended-api';
import { Field, Group } from '../agent-profiles/settings-fields';
import { changing } from '../agent-profiles/agent-changes';
import { openUnattended } from './open';

type Save = (change: Partial<UnattendedSettings>) => void;

function useSettings(): [UnattendedSettings | null, Save] {
  const [settings, setSettings] = useState<UnattendedSettings | null>(null);
  useEffect(() => {
    window.api
      .getUnattendedSettings()
      .then(setSettings)
      .catch(() => {});
  }, []);
  const save: Save = (change) => {
    void changing(() => window.api.saveUnattendedSettings(change)).then((next) => {
      if (next) setSettings(next);
    });
  };
  return [settings, save];
}

function Percent({ label, value, onSave }: Readonly<{ label: string; value: number; onSave: (value: number) => void }>): ReactElement {
  return <input type="number" className="settings-input" aria-label={label} min={0} max={100} defaultValue={value} onBlur={(event) => onSave(Number(event.target.value))} />;
}

function Clock({ label, value, onSave }: Readonly<{ label: string; value: string; onSave: (value: string) => void }>): ReactElement {
  return <input type="time" className="settings-input" aria-label={label} defaultValue={value} onBlur={(event) => onSave(event.target.value)} />;
}

function Reserve({ settings, save }: Readonly<{ settings: UnattendedSettings; save: Save }>): ReactElement {
  return (
    <>
      <Field label="Stop automatic work by day at" text="Percent of the usage. Scheduled tasks, the factory, the merge queue fixer and the night shift stop there; what you start never does. 0 is off.">
        <Percent label="By day, percent" value={settings.reserveDay} onSave={(reserveDay) => save({ reserveDay })} />
      </Field>
      <Field label="At night at" text="0 is off.">
        <Percent label="At night, percent" value={settings.reserveNight} onSave={(reserveNight) => save({ reserveNight })} />
      </Field>
      <Field label="The night is from, to">
        <Clock label="Night begins" value={settings.nightFrom} onSave={(nightFrom) => save({ nightFrom })} />
        <Clock label="Night ends" value={settings.nightTo} onSave={(nightTo) => save({ nightTo })} />
      </Field>
      <Field label="When the usage cannot be read">
        <select className="settings-select" aria-label="When the usage cannot be read" value={settings.unread} onChange={(event) => save({ unread: event.target.value === 'hold' ? 'hold' : 'start' })}>
          <option value="start">Start anyway, and tell me</option>
          <option value="hold">Wait</option>
        </select>
      </Field>
    </>
  );
}

export function UnattendedSettingsSection(): ReactElement | null {
  const [settings, save] = useSettings();
  if (!settings) return null;
  return (
    <Group title="While you are away">
      <Reserve settings={settings} save={save} />
      <Field label="Morning summary" text="One notification with what was done, what stopped and what to review. No model is asked. Empty is off.">
        <Clock label="Time of the morning summary" value={settings.morningAt} onSave={(morningAt) => save({ morningAt })} />
      </Field>
      <Field label="Night queue and waiting sessions">
        <button type="button" className="add-project-cancel-btn" onClick={openUnattended}>
          Show
        </button>
      </Field>
    </Group>
  );
}
