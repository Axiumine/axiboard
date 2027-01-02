// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Yes or no. What cannot be undone starts on No, and so does a yes that runs something or lets something in: there "y",
// an arrow or tab only moves to Yes, Enter gives it and any other key goes back (prepared.tsx). All of its text can be
// read, and such a yes is taken only once its end was on screen (read-text.tsx).
import { useTerminalDimensions } from '@opentui/react';
import { useState, type ReactNode } from 'react';
import { Button, DialogBox } from './dialog-box';
import type { Asked } from './dialog-store';
import { useKeys } from './hooks';
import { Prepared, usePrepared } from './prepared';
import { ReadText, useReading } from './read-text';
import { useTheme } from './theme';

/** The rows of the box that are not its text: the borders, the buttons, what says there is more and what Enter allows. */
const AROUND = 7;

export function ConfirmDialog({ asked }: Readonly<{ asked: Extract<Asked, { kind: 'confirm' }> }>): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  const [onYes, setOnYes] = useState(!asked.danger && !asked.allows);
  const reading = useReading(String(asked.id));
  const prepared = usePrepared(String(asked.id), true, reading.shown);
  const give = (): void => asked.answer(true);
  const yes = (): void => {
    if (!asked.allows) {
      if (prepared.alone()) give();
      return;
    }
    // Any other key goes back to No.
    setOnYes(false);
    reading.whenRead(() => prepared.prepare(`${asked.yes}?`, give));
  };
  // A press on the button is a yes of its own: no letter that could be part of a word.
  const press = (): void => {
    if (asked.allows) reading.whenRead(give);
    else give();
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
      <ReadText text={asked.text} reading={reading} focused rows={Math.max(1, screen.height - AROUND)} color={asked.danger ? theme.warning : theme.text} />
      <box flexDirection="row" paddingTop={1} flexShrink={0}>
        <Button label={asked.yes} focused={chosen} onPress={press} />
        <Button label="No" focused={!chosen} onPress={() => asked.answer(false)} />
      </box>
      <Prepared yes={prepared} />
    </DialogBox>
  );
}
