// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys that open the microphone of the computer from any app: chosen on a phone, recorded in Axiboard Remote, and
// refused when the system or a command of the computer has them, as in its own Settings › Voice.
import { useState } from 'react';

import { ShortcutField } from '@/components/agents/actions/ShortcutField';
import { ErrorText } from '@/components/form';
import { useComputerShortcuts } from '@/keys/queries';
import { COMMANDS, holderOf } from '@axiboard/shared/agents-actions-commands';
import { refusal, showKeys } from '@axiboard/shared/agents-actions-keys';
import type { DeviceShortcuts } from '@axiboard/shared/remote/dto-computer';

function problemWith(keys: string, shortcuts: DeviceShortcuts | undefined): string | null {
  if (!shortcuts || !keys) return null;
  const { isMac, changes } = shortcuts;
  const holder = holderOf(keys, changes, isMac);
  const other = COMMANDS.find(({ id }) => id === holder);
  return refusal(keys, isMac) ?? (other ? `${showKeys(keys, isMac)} is the shortcut of “${other.label}”: change that one first.` : null);
}

export function GlobalShortcut({ keys, onChange }: { keys: string; onChange: (keys: string) => void }) {
  const shortcuts = useComputerShortcuts().data;
  const [problem, setProblem] = useState('');
  const change = (next: string) => {
    const why = problemWith(next, shortcuts);
    setProblem(why ?? '');
    if (why === null) onChange(next);
  };
  return (
    <>
      <ShortcutField keys={keys} onChange={change} isMac={shortcuts?.isMac} problemOf={(next) => problemWith(next, shortcuts)} />
      <ErrorText>{problem}</ErrorText>
    </>
  );
}
