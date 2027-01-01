// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Yes or no. What cannot be undone starts on No, and so does a yes that runs something or lets something in: there "y",
// an arrow or tab only moves to Yes, Enter gives it and any other key goes back (prepared.tsx).
import { useState, type ReactNode } from 'react';
import { Button, DialogBox } from './dialog-box';
import type { Asked } from './dialog-store';
import { useKeys } from './hooks';
import { Prepared, usePrepared } from './prepared';
import { useTheme } from './theme';

export function ConfirmDialog({ asked }: Readonly<{ asked: Extract<Asked, { kind: 'confirm' }> }>): ReactNode {
  const theme = useTheme();
  const [onYes, setOnYes] = useState(!asked.danger && !asked.allows);
  const prepared = usePrepared(String(asked.id), true);
  const yes = (): void => {
    if (!asked.allows) {
      asked.answer(true);
      return;
    }
    // Any other key goes back to No.
    setOnYes(false);
    prepared.prepare(`${asked.yes}?`, () => asked.answer(true));
  };
  // Where the yes allows, moving to it prepares it.
  const flip = (): void => {
    if (asked.allows) yes();
    else setOnYes((was) => !was);
  };
  useKeys(true, [
    { key: 'y', label: 'yes', run: yes },
    { key: 'n', label: 'no', run: () => asked.answer(false) },
    { key: 'escape', run: () => asked.answer(false) },
    { key: 'left', label: 'choose', run: flip },
    { key: 'right', label: 'choose', run: flip },
    { key: 'tab', run: flip },
    { key: 'return', label: 'confirm', run: () => asked.answer(onYes) },
  ]);
  const chosen = onYes || prepared.asks !== null;
  return (
    <DialogBox title={asked.title}>
      <text fg={asked.danger ? theme.warning : theme.text}>{asked.text}</text>
      <box flexDirection="row" paddingTop={1} flexShrink={0}>
        <Button label={asked.yes} focused={chosen} onPress={() => asked.answer(true)} />
        <Button label="No" focused={!chosen} onPress={() => asked.answer(false)} />
      </box>
      <Prepared yes={prepared} />
    </DialogBox>
  );
}
