// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first steps in Axiboard, as the desktop app's (src/renderer/views/onboarding) but for the step of the voice, which
// is about dictating with the computer's own microphone, and a server opens none: the steps, and what each says of itself
// in their list.
import { FIRST_AGENTS } from '@axiboard/shared/first-steps';
import type { RemoteDevice, RemoteStatus } from '../../../../src/common/ipc/p3-answers';
import type { InstallationNow } from '../installers/installation';
import type { SettingRow } from '../settings/rows';

export type StepId = 'agents' | 'permissions' | 'notifications' | 'phone' | 'project';

interface Step {
  readonly id: StepId;
  readonly name: string;
}

export const STEPS: readonly Step[] = [
  { id: 'agents', name: 'Agents' },
  { id: 'permissions', name: 'Permissions' },
  { id: 'notifications', name: 'Notifications' },
  { id: 'phone', name: 'Phone' },
  { id: 'project', name: 'First project' },
];

export interface StepState {
  /** How it is now, in few words. */
  readonly line: string;
  /** What it is for is there. */
  readonly isSet: boolean;
  /** What Continue does before the next step; one that has it can be continued from, set or not. */
  readonly onContinue?: () => void;
}

/** On the place the start opened them at: only then is a permission mode suggested, and leaving it closes them. */
export const AT_START = { first: 'start' } as const;

/** The agents' ids, as the check of the installation names them (src/main/installation/parts.ts). */
export const AGENTS: ReadonlySet<string> = new Set(FIRST_AGENTS);

function agentsLine({ parts, problem }: InstallationNow, working: readonly string[]): string {
  if (problem !== null) return 'Not checked';
  if (parts.length === 0 || parts.some(({ isWaiting }) => isWaiting)) return 'Checking…';
  return working.join(', ') || 'None found';
}

export function agentsState(now: InstallationNow): StepState {
  const working = now.parts.flatMap(({ part, row }) => (row?.state === 'ok' ? [part.label] : []));
  return { line: agentsLine(now, working), isSet: working.length > 0 };
}

/** `rows`: those of Settings › Notifications that say what is called for. */
export function alertsState(rows: readonly SettingRow[]): StepState {
  const switches = rows.filter(({ kind }) => kind === 'switch');
  const on = switches.filter(({ value }) => value === 'On').length;
  return { line: on > 0 ? `${on} of ${switches.length} on` : 'Off', isSet: true };
}

interface PhoneNow {
  readonly status: RemoteStatus | undefined;
  readonly devices: readonly RemoteDevice[];
  readonly pairing: boolean;
}

function phoneLine({ status, devices, pairing }: PhoneNow): string {
  if (status === undefined) return '';
  if (!status.enabled) return 'Off';
  if (!status.running) return status.error ? 'Not started' : 'Off';
  if (pairing) return 'Waiting for a phone';
  return devices.map(({ name }) => name).join(', ') || 'On, with no phone';
}

export function phoneState(now: PhoneNow): StepState {
  const on = now.status !== undefined && now.status.enabled && now.status.running;
  return { line: phoneLine(now), isSet: on && now.devices.length > 0 };
}

/** The terminal makes the project in dialogs: nothing of it is written on the step. */
export const PROJECT_STATE: StepState = { line: 'Optional', isSet: false };

export interface Place {
  readonly now: StepId;
  /** The steps the user has been at. */
  readonly seen: ReadonlySet<StepId>;
}

/** Done, left out, or not decided yet. */
export function markOf(id: StepId, { isSet }: StepState, { now, seen }: Place): '✓' | '–' | '·' {
  if (!seen.has(id)) return '·';
  if (isSet) return '✓';
  return id === now ? '·' : '–';
}
