// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second step: what Claude may do without asking, which is the permission mode of Settings › CLIs, with the desktop's
// modes and words (@axiboard/shared/first-steps). Enter or space picks one, and only Continue saves it. Auto is
// suggested at the first start alone: who opens the steps again finds what they have, which may be no mode.
import type { InstallationRow } from '@axiboard/shared/installation';
import { FIRST_STEPS, NO_ASKING_MODE, PERMISSION_KEY, SUGGESTED_MODE, choicesWith, nameOfMode, noteOn, permissionNow, type Mode, type ModeChoice } from '@axiboard/shared/first-steps';
import { useRef, useState, type ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, Scroll, type ListRow } from '../../ui/kit';
import { SETTINGS_EVENTS, reasonOf, saveGlobal } from '../settings/store';
import type { StepState } from './model';
import { StepPage } from './step-page';

const WORDS = FIRST_STEPS.permissions;

export interface PermissionsState extends StepState {
  readonly choices: readonly ModeChoice[];
  /** Undefined when none is selected. */
  readonly picked: Mode | undefined;
  readonly pick: (mode: Mode) => void;
  /** What there is to know of the Claude Code of this computer. */
  readonly note: string;
  /** Why the mode could not be read or saved; '' when it could. */
  readonly problem: string;
}

/** The settings as they are saved: a mode never saved is told from Claude Code's own setting chosen. */
const useSavedSettings = () => useLoaded('first-steps:saved-settings', async (link) => fieldsOf(await link.computer('get-setting', 'global')), SETTINGS_EVENTS);

function useSaveMode(saved: () => void): { refused: string; save: (mode: Mode) => Promise<void> } {
  const { link, dialogs } = useShell();
  const [refused, setRefused] = useState('');
  const save = async (mode: Mode): Promise<void> => {
    setRefused('');
    try {
      await saveGlobal(link, { [PERMISSION_KEY]: mode });
      saved();
    } catch (error) {
      const why = reasonOf(error);
      setRefused(why);
      dialogs.notice(`${WORDS.notSaved}: ${why}`, 'error');
    }
  };
  return { refused, save };
}

/** `claude`: its row of the check of the installation, once it has one. */
export function usePermissions(claude: InstallationRow | undefined, isFirstTime: boolean): PermissionsState {
  const settings = useSavedSettings();
  const { refused, save } = useSaveMode(settings.reload);
  const [chosen, pick] = useState<Mode>();
  // The modes are those of what was there when the steps opened.
  const opened = useRef<readonly ModeChoice[] | null>(null);
  const note = noteOn(claude);
  const { data } = settings;
  if (!data) return { line: '', isSet: false, choices: [], picked: undefined, pick, note, problem: settings.error ?? '' };
  const { current, isToChoose, picked } = permissionNow({ saved: data[PERMISSION_KEY], chosen, isFirstTime, note });
  opened.current ??= choicesWith(isToChoose ? undefined : current);
  const onContinue =
    picked === undefined
      ? undefined
      : (): void => {
          if (picked !== current) void save(picked);
        };
  return {
    line: refused ? WORDS.notSaved : nameOfMode(current),
    isSet: !isToChoose,
    choices: opened.current,
    picked,
    pick,
    note,
    problem: refused,
    ...(onContinue && { onContinue }),
  };
}

const keyOf = ({ value }: ModeChoice): string => String(value);

function rowOf({ value, label }: ModeChoice, picked: Mode | undefined): ListRow {
  const isPicked = value === picked;
  return { title: label, mark: isPicked ? '(•)' : '( )', tone: isPicked ? 'accent' : 'muted', detail: value === SUGGESTED_MODE ? WORDS.suggested : undefined };
}

/** What stands under the modes: the warning of Bypass first, so that it is in sight on a short screen. */
function Said({ permissions, about }: Readonly<{ permissions: PermissionsState; about: string | undefined }>): ReactNode {
  const { picked, note, problem } = permissions;
  return (
    <Scroll focused={false} wrap>
      <box flexDirection="column" flexShrink={0}>
        {picked === NO_ASKING_MODE ? <Message text={`${WORDS.bypass} ${WORDS.bypassWhy}`} tone="danger" /> : null}
        {note ? <Message text={note} tone="warning" /> : null}
        {problem ? <Message text={problem} tone="danger" /> : null}
        {about ? <Message text={about} /> : null}
        <Message text={WORDS.more} />
      </box>
    </Scroll>
  );
}

export function PermissionsStep({ permissions, focused }: Readonly<{ permissions: PermissionsState; focused: ViewProps['focused'] }>): ReactNode {
  const { choices, picked, pick } = permissions;
  const [at, setAt] = useState<string | null>(null);
  // On the row the cursor went to, else on the one picked.
  const here = choices.find((one) => keyOf(one) === at) ?? choices.find((one) => one.value === picked) ?? choices[0];
  useKeys(focused, here ? [{ key: 'space', label: 'choose', lead: true, run: () => pick(here.value) }] : []);
  return (
    <StepPage title={WORDS.title} text={WORDS.text}>
      <box flexDirection="column" flexShrink={0} height={Math.max(1, choices.length)}>
        <List items={choices} keyOf={keyOf} row={(one) => rowOf(one, picked)} focused={focused} selected={here ? keyOf(here) : null} onSelect={(one) => setAt(keyOf(one))} onOpen={(one) => pick(one.value)} openOnClick empty={permissions.problem ? 'The settings cannot be read.' : 'Loading…'} />
      </box>
      <Said permissions={permissions} about={here?.desc} />
    </StepPage>
  );
}
