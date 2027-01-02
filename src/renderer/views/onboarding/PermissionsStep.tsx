// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second step: what Claude may do without asking, which is the permission mode of Settings › CLIs. Only Continue saves
// it. A mode is suggested at the first start alone: who opens the steps again finds what they have, which may be no mode.
import * as React from 'react';
import { versionAtLeast } from '../../../../shared/src/command-catalog-model';
import type { InstallationRow } from '../../../../shared/src/installation';
import { PERMISSION_MODES } from '../../../../shared/src/session-config';
import { FieldNote } from '../settings/FieldNote';
import type { StepSettings } from './step-settings';
import { StepPage } from './StepPage';
import type { StepState } from './StepPage';

const KEY = 'permissionMode';
const SUGGESTED = 'auto';
const BYPASS = 'bypassPermissions';
/** What Auto takes from 16 February 2027 (https://code.claude.com/docs/en/permission-modes). */
const AUTO_NEEDS = '2.1.345';

/** null is no mode: Claude Code's own setting. */
type Mode = string | null;

interface ModeChoice {
  value: Mode;
  label: string;
  desc?: string;
}

const CHOICES: readonly ModeChoice[] = [
  { value: SUGGESTED, label: 'Auto', desc: 'A second model checks most commands and network use, and blocks what looks risky. Few questions. It can be wrong, and it can push to your repository.' },
  { value: 'default', label: 'Manual', desc: 'Claude asks before most edits, commands and network use. Work with nobody at the computer stops at the first question.' },
  { value: 'acceptEdits', label: 'Accept edits', desc: 'Claude edits files in the folder by itself, and asks before most commands. Work with nobody at the computer stops there too.' },
  { value: BYPASS, label: 'Bypass', desc: 'Claude does everything without asking.' },
];

export interface PermissionsState extends StepState {
  choices: readonly ModeChoice[];
  /** Undefined when none is selected. */
  picked: Mode | undefined;
  pick: (mode: Mode) => void;
  /** What there is to know of the Claude Code of this computer. */
  note: string;
}

const isMode = (value: unknown): value is Mode => value === null || typeof value === 'string';

/** What keeps a mode from being suggested; nothing while it is not known. */
function noteOn(claude: InstallationRow | undefined): string {
  if (claude?.state === 'fix') return 'Claude Code was not found on this computer, or does not start. Your choice will hold once it works.';
  const { version } = claude ?? {};
  if (versionAtLeast(version, AUTO_NEEDS) !== false) return '';
  return `From 16 February 2027 Auto needs Claude Code ${AUTO_NEEDS} or newer, and this computer has ${version}. Update it before you choose Auto.`;
}

/** The four, and the mode there was when the steps opened if it is another one of the settings'. */
function choicesWith(mode: Mode | undefined): readonly ModeChoice[] {
  const isListed = mode === undefined || CHOICES.some(({ value }) => value === mode);
  return isListed ? CHOICES : [...CHOICES, ...PERMISSION_MODES.filter(({ value }) => value === mode)];
}

const nameOf = (mode: Mode): string => [...CHOICES, ...PERMISSION_MODES].find(({ value }) => value === mode)?.label ?? String(mode);

export function usePermissions({ values, fields, set }: StepSettings, claude: InstallationRow | undefined, isFirstTime: boolean): PermissionsState {
  const saved = isMode(values[KEY]) ? values[KEY] : undefined;
  /** Without one saved Claude Code's own setting holds. */
  const current = saved ?? null;
  const isToChoose = isFirstTime && saved === undefined;
  const [choices] = React.useState(() => choicesWith(isToChoose ? undefined : current));
  const [chosen, pick] = React.useState<Mode>();
  const saving = React.useSyncExternalStore(fields.subscribe, () => fields.noteOf(KEY));
  const note = noteOn(claude);
  const suggested = note ? undefined : SUGGESTED;
  const atFirst = isToChoose ? suggested : current;
  const picked = chosen === undefined ? atFirst : chosen;
  return {
    choices,
    picked,
    pick,
    note,
    line: saving?.error ? 'Not saved' : nameOf(current),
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
        {value === SUGGESTED ? <span className="inst-copy">suggested</span> : null}
        <span className="settings-description">{desc}</span>
      </span>
    </label>
  );
}

export function PermissionsStep({ permissions, settings }: Readonly<{ permissions: PermissionsState; settings: StepSettings }>): React.ReactElement {
  const { choices, picked, pick, note } = permissions;
  return (
    <StepPage title="How Claude Code asks" text="Choose what Claude may do without asking you. It holds for every Claude session Axiboard starts, also those started by other sessions and by scheduled tasks. A folder, a task or an agent can have its own.">
      {note ? <div className="settings-notice">{note}</div> : null}
      <div role="radiogroup" aria-label="Permission mode">
        {choices.map((choice) => (
          <ModeRow key={choice.value} choice={choice} isPicked={choice.value === picked} pick={pick} />
        ))}
      </div>
      {picked === BYPASS ? (
        <div className="settings-notice" role="alert">
          <strong>Nothing checks what Claude does.</strong> A mistake, or a text it reads on a web page or in a repository, can delete files or send your data away. Use it only in a container or a virtual machine.
        </div>
      ) : null}
      <div className="settings-description">
        The software factory and installs in the background have permissions of their own. You can change this in Settings › CLIs.
        <FieldNote fields={settings.fields} slot={KEY} />
      </div>
    </StepPage>
  );
}
