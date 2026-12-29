// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Yes or no. What cannot be undone starts on No.
import { useState, type ReactNode } from 'react';
import { Button, DialogBox } from './dialog-box';
import type { Asked } from './dialog-store';
import { useKeys } from './hooks';
import { useTheme } from './theme';

export function ConfirmDialog({ asked }: Readonly<{ asked: Extract<Asked, { kind: 'confirm' }> }>): ReactNode {
  const theme = useTheme();
  const [onYes, setOnYes] = useState(!asked.danger);
  const flip = (): void => setOnYes((was) => !was);
  useKeys(true, [
    { key: 'y', label: 'yes', run: () => asked.answer(true) },
    { key: 'n', label: 'no', run: () => asked.answer(false) },
    { key: 'escape', run: () => asked.answer(false) },
    { key: 'left', label: 'choose', run: flip },
    { key: 'right', label: 'choose', run: flip },
    { key: 'tab', run: flip },
    { key: 'return', label: 'confirm', run: () => asked.answer(onYes) },
  ]);
  return (
    <DialogBox title={asked.title}>
      <text fg={asked.danger ? theme.warning : theme.text}>{asked.text}</text>
      <box flexDirection="row" paddingTop={1} flexShrink={0}>
        <Button label={asked.yes} focused={onYes} onPress={() => asked.answer(true)} />
        <Button label="No" focused={!onYes} onPress={() => asked.answer(false)} />
      </box>
    </DialogBox>
  );
}
