// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Yes or no. What cannot be undone starts on No, and so does a yes that runs something or lets something in: there "y",
// an arrow or tab only moves to Yes, Enter gives it and any other key goes back (prepared.tsx). All of its text can be
// read, and such a yes is taken only once its end was on screen (read-text.tsx). With a second yes there are three
// buttons: the arrows and tab move among them, Enter or its letter prepares a yes and Enter gives it.
import { useTerminalDimensions } from '@opentui/react';
import { useState, type ReactNode } from 'react';
import { present } from '../../../src/common/present';
import type { KeyBinding } from './contract';
import { Button, DialogBox } from './dialog-box';
import type { Asked } from './dialog-store';
import { useKeys } from './hooks';
import { Prepared, usePrepared } from './prepared';
import { ReadText, useReading } from './read-text';
import { useTheme } from './theme';

/** The rows of the box that are not its text: the borders, the buttons, what says there is more and what Enter allows. */
const AROUND = 7;

/** The columns three buttons need in one row. */
const THREE_WIDE = 60;

/** The buttons, from the left. */
const SPOTS = ['yes', 'other', 'no'] as const;
type Spot = (typeof SPOTS)[number];

type Confirm = Extract<Asked, { kind: 'confirm' }>;

/** Which button has the focus, and what the keys and the mouse do with them. */
function useButtons(asked: Confirm) {
  const [at, setAt] = useState<Spot>(asked.danger || asked.allows ? 'no' : 'yes');
  // The yes that is prepared: its button has the focus meanwhile.
  const [ready, setReady] = useState<Spot>('yes');
  const reading = useReading(String(asked.id));
  const prepared = usePrepared(String(asked.id), true, reading.shown);
  const give = (spot: Spot) => (): void => {
    if (spot === 'other') asked.other?.take();
    asked.answer(spot === 'yes');
  };
  const say = (spot: Spot) => (): void => {
    if (!asked.allows) {
      if (prepared.alone()) give(spot)();
      return;
    }
    // Any other key goes back to No.
    setAt('no');
    setReady(spot);
    const label = spot === 'other' && asked.other ? asked.other.label : asked.yes;
    reading.whenRead(() => prepared.prepare(`${label}?`, give(spot)));
  };
  // A press on the button is a yes of its own: no letter that could be part of a word.
  const press = (spot: Spot) => (): void => {
    if (asked.allows) reading.whenRead(give(spot));
    else give(spot)();
  };
  // With one yes, moving to it prepares it where it allows.
  const flip = (): void => {
    if (asked.allows) say('yes')();
    else setAt((was) => (was === 'yes' ? 'no' : 'yes'));
  };
  const move = (by: number) => (): void => {
    if (asked.other) setAt((was) => present(SPOTS[(SPOTS.indexOf(was) + by + SPOTS.length) % SPOTS.length], 'a button'));
    else flip();
  };
  const enter = (): void => {
    if (at === 'no') asked.answer(false);
    else if (asked.allows) say(at)();
    else give(at)();
  };
  return { chosen: prepared.asks === null ? at : ready, reading, prepared, say, press, move, enter };
}

export function ConfirmDialog({ asked }: Readonly<{ asked: Confirm }>): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  const { chosen, reading, prepared, say, press, move, enter } = useButtons(asked);
  const no = (): void => asked.answer(false);
  const second: KeyBinding[] = asked.other ? [{ key: 'o', label: asked.other.label.toLowerCase(), run: say('other') }] : [];
  useKeys(true, [{ key: 'y', label: 'yes', run: say('yes') }, ...second, { key: 'n', label: 'no', run: no }, { key: 'escape', run: no }, { key: 'left', label: 'choose', run: move(-1) }, { key: 'right', label: 'choose', run: move(1) }, { key: 'tab', run: move(1) }, { key: 'return', label: 'confirm', run: enter }]);
  return (
    <DialogBox title={asked.title} least={asked.other ? THREE_WIDE : undefined}>
      <ReadText text={asked.text} reading={reading} focused rows={Math.max(1, screen.height - AROUND)} color={asked.danger ? theme.warning : theme.text} />
      <box flexDirection="row" flexWrap="wrap" paddingTop={1} flexShrink={0}>
        <Button label={asked.yes} focused={chosen === 'yes'} onPress={press('yes')} />
        {asked.other ? <Button label={asked.other.label} focused={chosen === 'other'} onPress={press('other')} /> : null}
        <Button label={asked.no} focused={chosen === 'no'} onPress={no} />
      </box>
      <Prepared yes={prepared} />
    </DialogBox>
  );
}
