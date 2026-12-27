// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the schedule dialog (ScheduleDialog.tsx): name, track, when,
// prompt, CLI, session settings and the switches. The fields are uncontrolled
// where the dialog reads them when saving.
import type { ChangeEvent, ReactElement, RefObject } from 'react';
import { describeTiming, presets, weekdays } from './schedule-time-globals';
import { pad2 } from './schedule-form';
import type { CliOption } from './schedule-form';
import type { ScheduleProject } from './schedules-model';

interface ToggleProps {
  readonly label: string;
  readonly help: string;
  readonly id: string;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly checked: boolean;
}

/** A row with a switch, read when saving. */
export function ToggleRow({ label, help, id, inputRef, checked }: ToggleProps): ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        <div className="settings-description">{help}</div>
      </div>
      <div className="settings-field-control">
        <label className="settings-toggle">
          <input ref={inputRef} type="checkbox" id={id} defaultChecked={checked} />
          <span className="settings-toggle-slider"></span>
        </label>
      </div>
    </div>
  );
}

export function NameField({ inputRef, value }: Readonly<{ inputRef: RefObject<HTMLInputElement | null>; value: string }>): ReactElement {
  return (
    <div className="settings-field settings-field-wide">
      <div className="settings-field-info">
        <span className="settings-label">Name</span>
      </div>
      <div className="settings-field-control">
        <input ref={inputRef} type="text" className="settings-input" id="sd-name" placeholder="e.g. Morning digest" defaultValue={value} />
      </div>
    </div>
  );
}

interface TrackFieldProps {
  readonly trackRef: RefObject<HTMLSelectElement | null>;
  readonly tracks: NonNullable<ScheduleProject['tracks']>;
  readonly selected: string;
  readonly onChange: () => void;
}

/** Which track of the project the task belongs to. */
export function TrackField({ trackRef, tracks, selected, onChange }: TrackFieldProps): ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">Track</span>
        <div className="settings-description">Sessions it starts land here and run where the track's sessions start</div>
      </div>
      <div className="settings-field-control">
        <select ref={trackRef} className="settings-select" id="sd-track" defaultValue={selected || undefined} onChange={onChange}>
          <option value="">General</option>
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** The fields of a preset's timing: only the ones the preset needs show. */
export interface TimeRefs {
  readonly weekday: RefObject<HTMLSelectElement | null>;
  readonly time: RefObject<HTMLInputElement | null>;
  readonly runAt: RefObject<HTMLInputElement | null>;
  readonly minute: RefObject<HTMLInputElement | null>;
}

interface TimeRowProps {
  readonly every: string;
  readonly refs: TimeRefs;
  readonly start: { readonly weekday: number; readonly atHour: number; readonly atMinute: number; readonly runAt: string };
  readonly onChange: () => void;
}

function TimeRow({ every, refs, start, onChange }: TimeRowProps): ReactElement {
  const timeRowHidden = every === 'cron' || every === '15m' || every === '30m';
  return (
    <div className="sd-time-row" id="sd-time-row" hidden={timeRowHidden}>
      <label id="sd-weekday-wrap" hidden={every !== 'week'}>
        on{' '}
        <select ref={refs.weekday} className="settings-select" id="sd-weekday" defaultValue={String(start.weekday)} onChange={onChange}>
          {weekdays().map((d, i) => (
            <option key={d} value={i}>
              {d}
            </option>
          ))}
        </select>
      </label>
      <label id="sd-time-wrap" hidden={!['day', 'weekdays', 'week'].includes(every)}>
        at <input ref={refs.time} type="time" className="settings-input settings-input-compact sd-time" id="sd-time" defaultValue={`${pad2(start.atHour)}:${pad2(start.atMinute)}`} onInput={onChange} />
      </label>
      <label id="sd-runat-wrap" hidden={every !== 'once'}>
        on <input ref={refs.runAt} type="datetime-local" className="settings-input sd-runat" id="sd-runat" defaultValue={start.runAt} onInput={onChange} />
      </label>
      <label id="sd-minute-wrap" hidden={every !== 'hour'}>
        at minute <input ref={refs.minute} type="number" min="0" max="59" className="settings-input settings-input-compact" id="sd-minute" defaultValue={start.atMinute} onInput={onChange} />
      </label>
    </div>
  );
}

interface WhenFieldProps extends TimeRowProps {
  readonly desc: string;
  readonly cron: string | null;
  readonly onPick: (every: string) => void;
}

/** When the task runs: a preset, then its time. */
export function WhenField({ desc, cron, onPick, ...row }: WhenFieldProps): ReactElement {
  return (
    <div className="settings-field settings-field-wide">
      <div className="settings-field-info">
        <span className="settings-label">When</span>
        <div className="settings-description" id="sd-when-desc">
          {desc}
        </div>
      </div>
      <div className="settings-field-control sd-when">
        <div className="sd-presets" id="sd-presets">
          {presets().map((p) => (
            <button key={p.every} type="button" className={`permission-option sd-preset${row.every === p.every ? ' selected' : ''}`} data-every={p.every} onClick={() => onPick(p.every)}>
              <span className="perm-name">{p.label}</span>
            </button>
          ))}
          {row.every === 'cron' && (
            <div className="sd-cron-note">
              Keeps the file's timing: <strong>{describeTiming({ every: 'cron', cron })}</strong>. Pick a preset to replace it — there is no way back.
            </div>
          )}
        </div>
        <TimeRow {...row} />
      </div>
    </div>
  );
}

interface PromptFieldProps {
  readonly inputRef: RefObject<HTMLTextAreaElement | null>;
  readonly help: string;
  readonly value: string;
  readonly onChange: () => void;
}

export function PromptField({ inputRef, help, value, onChange }: PromptFieldProps): ReactElement {
  return (
    <div className="settings-field settings-field-wide">
      <div className="settings-field-info">
        <span className="settings-label">Prompt</span>
        <div className="settings-description">{help}</div>
      </div>
      <div className="settings-field-control">
        <textarea ref={inputRef} className="settings-input sd-prompt" id="sd-prompt" rows={6} placeholder="What should the session do?" defaultValue={value} onChange={onChange} />
      </div>
    </div>
  );
}

interface CliFieldProps {
  readonly selectRef: RefObject<HTMLSelectElement | null>;
  readonly value: string;
  readonly options: readonly CliOption[];
  readonly onChange: (e: ChangeEvent<HTMLSelectElement>) => void;
}

export function CliField({ selectRef, value, options, onChange }: CliFieldProps): ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">CLI</span>
      </div>
      <div className="settings-field-control">
        <select ref={selectRef} className="settings-select" id="sd-cli" value={value} onChange={onChange}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

interface ConfigModeProps {
  readonly text: string;
  readonly title: string | undefined;
  readonly mode: string;
  readonly disabled: boolean;
  readonly onChange: (e: ChangeEvent<HTMLSelectElement>) => void;
}

/** Whether the task keeps the folder's session settings or its own. */
export function ConfigModeField({ text, title, mode, disabled, onChange }: ConfigModeProps): ReactElement {
  return (
    <div className="settings-field settings-field-wide">
      <div className="settings-field-info">
        <span className="settings-label">Session Settings</span>
        <div className="settings-description" id="sd-defaults-folder" title={title}>
          {text}
        </div>
      </div>
      <div className="settings-field-control">
        <select className="settings-select" id="sd-config-mode" aria-label="Session settings" disabled={disabled} value={mode} onChange={onChange}>
          <option value="defaults">Use folder defaults</option>
          <option value="custom">Customize</option>
        </select>
      </div>
    </div>
  );
}
