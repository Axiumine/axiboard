// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs: the quota reserve with its hours, the morning summary, and what goes on while you are
// away. Each value is saved as it is changed, on this computer.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { UnattendedSettings } from '../../../common/ipc/agents-unattended-api';
import { AWAY_WORDS } from '../../../../shared/src/agents-away-unattended';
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
      <Field label={AWAY_WORDS.byDay} text={AWAY_WORDS.byDayText}>
        <Percent label={AWAY_WORDS.byDayLabel} value={settings.reserveDay} onSave={(reserveDay) => save({ reserveDay })} />
      </Field>
      <Field label={AWAY_WORDS.atNight} text={AWAY_WORDS.atNightText}>
        <Percent label={AWAY_WORDS.atNightLabel} value={settings.reserveNight} onSave={(reserveNight) => save({ reserveNight })} />
      </Field>
      <Field label={AWAY_WORDS.nightHours}>
        <Clock label={AWAY_WORDS.nightBegins} value={settings.nightFrom} onSave={(nightFrom) => save({ nightFrom })} />
        <Clock label={AWAY_WORDS.nightEnds} value={settings.nightTo} onSave={(nightTo) => save({ nightTo })} />
      </Field>
      <Field label={AWAY_WORDS.unread}>
        <select className="settings-select" aria-label={AWAY_WORDS.unread} value={settings.unread} onChange={(event) => save({ unread: event.target.value === 'hold' ? 'hold' : 'start' })}>
          <option value="start">{AWAY_WORDS.unreadStart}</option>
          <option value="hold">{AWAY_WORDS.unreadHold}</option>
        </select>
      </Field>
    </>
  );
}

export function UnattendedSettingsSection(): ReactElement | null {
  const [settings, save] = useSettings();
  if (!settings) return null;
  return (
    <Group title={AWAY_WORDS.away}>
      <Reserve settings={settings} save={save} />
      <Field label={AWAY_WORDS.morning} text={AWAY_WORDS.morningText}>
        <Clock label={AWAY_WORDS.morningLabel} value={settings.morningAt} onSave={(morningAt) => save({ morningAt })} />
      </Field>
      <Field label={AWAY_WORDS.queue}>
        <button type="button" className="add-project-cancel-btn" onClick={openUnattended}>
          Show
        </button>
      </Field>
    </Group>
  );
}
