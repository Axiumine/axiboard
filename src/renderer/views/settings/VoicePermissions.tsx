// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Without asking: what the voice does as soon as it is said, each kind with its switch, and all of them at once.
import * as React from 'react';
import { VOICE_FIELDS } from '../../../../shared/src/settings-voice';
import type { FieldState } from './field-state';
import { FieldNote } from './FieldNote';
import type { SavedSettings, SaveSettings } from './saved-settings';
import { VoiceSwitch } from './VoiceField';

const SECTION = 'Without asking';
const KEYS = VOICE_FIELDS.filter(({ section }) => section === SECTION).map(({ key }) => key);
const ALL = 'voiceMayAll';
const allOf = (isOn: boolean): SavedSettings => Object.fromEntries(KEYS.map((key) => [key, isOn]));

export function VoicePermissions({ values, save, fields }: Readonly<{ values: SavedSettings; save: SaveSettings; fields: FieldState }>): React.ReactElement {
  const on = KEYS.filter((key) => values[key] === true);
  return (
    <div className="settings-section" id="sv-voice-permissions">
      <div className="settings-section-title">{SECTION}</div>
      <div className="settings-field">
        <div className="settings-field-info">
          <span className="settings-label">Commands that need no yes</span>
          <FieldNote fields={fields} slot={ALL} />
          <div className="settings-description">Axiboard asks before it does any of these. What you turn on is done as soon as you say it, also when it was misheard. Reading and finding never ask.</div>
        </div>
        <div className="settings-field-control">
          {on.length < KEYS.length ? (
            <button
              type="button"
              className="settings-check-updates-btn"
              onClick={() => {
                save(ALL, allOf(true));
              }}
            >
              Allow all
            </button>
          ) : null}
          {on.length > 0 ? (
            <button
              type="button"
              className="settings-check-updates-btn"
              onClick={() => {
                save(ALL, allOf(false));
              }}
            >
              Always ask
            </button>
          ) : null}
        </div>
      </div>
      {KEYS.map((key) => (
        <VoiceSwitch
          key={key}
          name={key}
          fields={fields}
          isOn={on.includes(key)}
          save={(name, value) => {
            save(name, { [name]: value });
          }}
        />
      ))}
    </div>
  );
}
