// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A second window that asks to be let in (--attach). It comes by itself over any page and takes no key: its command, or a
// click, opens the box that is answered. So no key typed into a terminal lets a window in, as for Axiboard's questions.
// In the box "y" alone lets nobody in: Enter does (prepared.tsx).
import { useTerminalDimensions } from '@opentui/react';
import { useEffect, type ReactNode } from 'react';
import type { AskListener, WindowAsk } from '../link/window-wire';
import { useCommands } from './command-registry';
import type { KeyBinding } from './contract';
import { Button, DialogBox } from './dialog-box';
import type { DialogHost } from './dialog-store';
import { useSettled } from './guards';
import { useKeys } from './hooks';
import { useKeysOf } from './prefix';
import { Prepared, usePrepared } from './prepared';
import { useStore, type Store } from './store';
import { useTheme } from './theme';
import type { Waiting } from './waiting';

const COMMAND = 'answer-window';
const WIDTH = 56;

/** The engine's question, kept where the layer below reads it. One waits at a time (engine/window-door.ts). */
export const askInto =
  (asks: Store<WindowAsk | null>): AskListener =>
  (ask) => {
    asks.set(() => ask);
    return () => asks.set(() => null);
  };

/**
 * `low`: with the palette open, two lines with no frame at the foot of the screen. The palette leaves them free at
 * 80×24, so they cover neither what is typed nor the row that Enter would run.
 */
function Notice({ code, low, onPress }: Readonly<{ code: string; low: boolean; onPress: () => void }>): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  const keys = useKeysOf(COMMAND);
  const how = <text fg={theme.accent}>{`${keys} (or a click) to answer`}</text>;
  if (low) {
    return (
      <box position="absolute" left={0} bottom={0} width="100%" zIndex={95} backgroundColor={theme.raised} flexDirection="column" alignItems="center" onMouseDown={onPress}>
        <text fg={theme.warning}>{`A window asks to come in. Its code: ${code}`}</text>
        {how}
      </box>
    );
  }
  return (
    <box position="absolute" left={0} top={2} width="100%" zIndex={95} alignItems="center">
      <box width={Math.min(WIDTH, screen.width)} border borderStyle="rounded" borderColor={theme.warning} backgroundColor={theme.raised} title=" A window asks to come in " titleColor={theme.text} flexDirection="column" paddingLeft={1} paddingRight={1} onMouseDown={onPress}>
        <text fg={theme.text}>{`Its code: ${code}`}</text>
        {how}
      </box>
    </box>
  );
}

/** The question itself, with the keyboard to itself. It starts on Refuse, and a yes waits a moment. */
function Answering({ ask, close }: Readonly<{ ask: WindowAsk; close: () => void }>): ReactNode {
  const theme = useTheme();
  const settled = useSettled(ask.code);
  const prepared = usePrepared(ask.code, true);
  const give = (yes: boolean) => (): void => {
    if (yes && !settled) return;
    ask.answer(yes);
    close();
  };
  const onYes = prepared.asks !== null;
  // Moving to Yes is preparing it: any other key then goes back to Refuse.
  const choose = (): void => {
    if (settled) prepared.prepare('Let it in?', give(true));
  };
  const keys: KeyBinding[] = [
    { key: 'y', label: 'let it in', run: choose },
    { key: 'n', label: 'refuse', run: give(false) },
    { key: 'escape', run: give(false) },
    { key: 'left', label: 'choose', run: choose },
    { key: 'right', label: 'choose', run: choose },
    { key: 'tab', run: choose },
    { key: 'return', label: 'confirm', run: give(false) },
  ];
  useKeys(true, keys);
  return (
    <DialogBox title="Let a second window in?">
      <text fg={theme.text}>{`A window of Axiboard Server asks to come in, with the code ${ask.code}.`}</text>
      <text fg={theme.warning}>Let it in only if the window you started shows this code: it can then do all that you do here, until one of the two closes.</text>
      <box flexDirection="row" paddingTop={1} flexShrink={0}>
        <Button label="Let it in" focused={onYes} onPress={give(true)} />
        <Button label="Refuse" focused={!onYes} onPress={give(false)} />
      </box>
      <Prepared yes={prepared} />
    </DialogBox>
  );
}

/**
 * The box is that of the question it was opened for, and goes once nobody can answer that one any more. A dialog over it
 * takes it off the screen for a while: it must not come back with the question of a window that asked since.
 */
function AskBox({ asks, ask, close }: Readonly<{ asks: Store<WindowAsk | null>; ask: WindowAsk; close: () => void }>): ReactNode {
  const live = useStore(asks) === ask;
  useEffect(() => {
    if (!live) close();
  }, [live, close]);
  return live ? <Answering key={ask.code} ask={ask} close={close} /> : null;
}

interface LayerProps {
  readonly asks: Store<WindowAsk | null>;
  readonly waiting: Waiting;
  readonly dialogs: DialogHost;
  /** The palette is open. */
  readonly palette: boolean;
}

export function WindowAskLayer({ asks, waiting, dialogs, palette }: LayerProps): ReactNode {
  const ask = useStore(asks);
  const boxed = useStore(waiting.box) !== null;
  const asked = useStore(dialogs.asked).length > 0;
  const open = (shown: WindowAsk) => (): void => waiting.box.set(() => (close) => <AskBox asks={asks} ask={shown} close={close} />);
  useCommands(ask ? [{ id: COMMAND, label: 'Answer the window that asks to come in', group: 'Axiboard', run: open(ask) }] : []);
  // A box or a dialog that is open is answered first.
  return ask && !boxed && !asked ? <Notice code={ask.code} low={palette} onPress={open(ask)} /> : null;
}
