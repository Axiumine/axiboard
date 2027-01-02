// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An error too long for a line, as what a program said when it failed: its first words on screen, the rest scrolled to.
// It takes the keys, so that the one that closes it does nothing else.
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { Button, DialogBox } from './dialog-box';
import type { Asked } from './dialog-store';
import { useKeys } from './hooks';
import { plainText } from './plain-text';
import { ReadText, useReading } from './read-text';
import { useTheme } from './theme';

/** The rows of the box that are not its text: the borders, the button and what says there is more. */
const AROUND = 6;

export function ReportDialog({ asked }: Readonly<{ asked: Extract<Asked, { kind: 'report' }> }>): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  const text = plainText(asked.text);
  const reading = useReading(`${asked.id} ${text}`);
  useKeys(true, [
    { key: 'return', label: 'close', run: asked.answer },
    { key: 'escape', run: asked.answer },
  ]);
  return (
    <DialogBox title={asked.title}>
      <ReadText text={text} reading={reading} focused rows={Math.max(1, screen.height - AROUND)} color={theme.danger} />
      <box flexDirection="row" paddingTop={1} flexShrink={0}>
        <Button label="Close" focused onPress={asked.answer} />
      </box>
    </DialogBox>
  );
}
