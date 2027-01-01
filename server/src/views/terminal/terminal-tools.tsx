// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop's terminal does beside running a program: find, scrolling by keys and links. Nothing here takes a
// key from the program until it is asked for, by a command (commands.ts). While the history is on screen its keys
// scroll; any other key goes to the program, which brings the live screen back, as in the desktop's terminal. A press
// of the mouse in the terminal takes the keys from the find bar, which stays as the desktop's does, and closes the list
// of links.
import type { EmbeddedTerminalRenderable, MouseEvent } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useCommands } from '../../ui/command-registry';
import { titleOf, type CommandId } from '../../ui/commands';
import type { KeyBinding } from '../../ui/contract';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { LEFT_BUTTON } from '../../ui/mouse';
import type { Command } from '../../ui/palette-model';
import { useAskSelection } from '../agents/file-agents';
import { screenOf, type TerminalScreen } from '../../ui/terminal-screen';
import { useTheme } from '../../ui/theme';
import { FindLine } from './find-line';
import { useTerminalFind, type TerminalFind } from './find-state';
import { LinkList } from './link-list';
import { linksIn, type LinkHit } from './link-model';
import { contextOf, targetsOf } from './link-targets';
import { useOpenLink } from './open-link';
import type { OutputMarks } from './output-marks';
import { indexAt, linesInSight, scroll, topOf, type Motion } from './scrollback';

type Mode = 'off' | 'scroll' | 'find' | 'links';

/** What is read of a mouse event. */
export type Pressed = Pick<MouseEvent, 'type' | 'button' | 'x' | 'y'>;

export interface ToolParts {
  readonly sessionId: string;
  /** The box in front of its screen: it offers the commands. */
  readonly front: boolean;
  readonly focused: boolean;
  /** The terminal on screen, once it is drawn. */
  readonly terminal: () => EmbeddedTerminalRenderable | null;
  readonly marks: OutputMarks;
  /** A command of these tools was run: the panel beside gives the keyboard back. */
  readonly onCommand: () => void;
}

export interface TerminalTools {
  /** The find bar or the list of links has the keyboard: the program gets no key. */
  readonly holdsKeys: boolean;
  readonly bar: ReactNode;
  /** The user typed for the program. */
  readonly typed: () => void;
  /** The mouse was pressed in the terminal, which takes the keys: also of a program that takes the mouse. */
  readonly taken: () => void;
  /** The mouse pressed and released in one cell: as in the desktop's terminal, it opens the link there. */
  readonly press: (event: Pressed) => void;
}

const MOTIONS: readonly [CommandId, Motion][] = [
  ['scroll-line-up', 'line-up'],
  ['scroll-line-down', 'line-down'],
  ['scroll-page-up', 'page-up'],
  ['scroll-page-down', 'page-down'],
  ['scroll-top', 'top'],
  ['scroll-bottom', 'bottom'],
];

const SCROLL_KEYS: readonly { key: string; label: string; motion: Motion }[] = [
  { key: 'up', label: 'line', motion: 'line-up' },
  { key: 'down', label: 'line', motion: 'line-down' },
  { key: 'pageup', label: 'page', motion: 'page-up' },
  { key: 'pagedown', label: 'page', motion: 'page-down' },
  { key: '[', label: 'page', motion: 'page-up' },
  { key: ']', label: 'page', motion: 'page-down' },
  { key: 'home', label: 'top', motion: 'top' },
  { key: 'end', label: 'bottom', motion: 'bottom' },
];

interface Tools {
  readonly mode: Mode;
  /** The find bar stays, without the keys: the terminal has them. */
  readonly away: boolean;
  readonly setAway: (away: boolean) => void;
  /** Where the history is. */
  readonly place: string;
  readonly setPlace: (place: string) => void;
  readonly setMode: (mode: Mode) => void;
  readonly screen: () => TerminalScreen | null;
  readonly find: TerminalFind;
  /** How many times the find was asked for. */
  readonly opened: number;
  readonly move: (motion: Motion) => void;
  readonly openFind: () => void;
  /** Leaves the find bar, the list or the history. */
  readonly leave: () => void;
}

/** What is selected with the mouse; '' for nothing. */
const selectedOf = (terminal: EmbeddedTerminalRenderable | null): string => (terminal?.hasSelection() ? terminal.getSelectedText() : '');

/** What is selected starts the find, when it is one line. */
const seedOf = (terminal: EmbeddedTerminalRenderable | null): string => {
  const chosen = selectedOf(terminal);
  return chosen.includes('\n') ? '' : chosen;
};

const placeOfScreen = (on: TerminalScreen): string => `line ${topOf(on) + 1} of ${on.position().total}`;

function useModes(parts: ToolParts): Tools {
  const [mode, setMode] = useState<Mode>('off');
  const [away, setAway] = useState(false);
  const [place, setPlace] = useState('');
  const [opened, setOpened] = useState(0);
  const renderer = useRenderer();
  const screen = (): TerminalScreen | null => {
    const terminal = parts.terminal();
    return terminal ? screenOf(terminal) : null;
  };
  const find = useTerminalFind(screen);
  const move = (motion: Motion): void => {
    const on = screen();
    if (!on) return;
    const offset = scroll(on, motion);
    setPlace(placeOfScreen(on));
    if (mode !== 'find') setMode(offset > 0 ? 'scroll' : 'off');
  };
  const openFind = (): void => {
    const seed = seedOf(parts.terminal());
    // The mouse's selection goes before the search: the bar selects its own text, and that would take the mark with it.
    renderer.clearSelection();
    setAway(false);
    setOpened((times) => times + 1);
    setMode('find');
    find.change(seed ? { query: seed } : {});
  };
  const leave = (): void => {
    if (mode === 'find') find.close();
    setMode('off');
  };
  return { mode, away, setAway, place, setPlace, setMode, screen, find, opened, move, openFind, leave };
}

/**
 * The history can go without a key: the wheel reaches its end, or the program clears it. The live screen is then on, and
 * its keys are the program's again.
 */
function useBackAtLive({ terminal }: ToolParts, { mode, screen, setMode, setPlace }: Tools): void {
  useEffect(() => {
    const drawn = terminal();
    const on = screen();
    if (mode !== 'scroll' || !drawn || !on) return undefined;
    drawn.onScreenChange = () => {
      if (on.position().offset > 0) setPlace(placeOfScreen(on));
      else setMode('off');
    };
    return () => {
      drawn.onScreenChange = undefined;
    };
  });
}

function useToolCommands({ front, onCommand }: ToolParts, { move, openFind, leave, setMode }: Tools): void {
  const command = (id: CommandId, run: () => void): Command => ({
    id,
    label: titleOf(id),
    group: 'Session',
    run: () => {
      onCommand();
      run();
    },
  });
  const links = (): void => {
    leave();
    setMode('links');
  };
  useCommands(front ? [command('terminal-find', openFind), command('terminal-links', links), ...MOTIONS.map(([id, motion]) => command(id, () => move(motion)))] : []);
}

/** The keys while the history is on screen. */
function useScrollKeys(focused: boolean, { mode, move, openFind, setMode }: Tools): void {
  const back = (): void => {
    move('bottom');
    setMode('off');
  };
  const keys: KeyBinding[] = [...SCROLL_KEYS.map(({ key, label, motion }) => ({ key, label, run: () => move(motion) })), { key: '/', label: 'find', run: openFind }, { key: 'ctrl+f', run: openFind }, { key: 'escape', label: 'back', run: back }];
  useKeys(focused && mode === 'scroll', keys);
}

/** The link drawn in a cell of the terminal, or none: a cell is in one line, and in no more than one link of it. */
function linkAt(on: TerminalScreen, cell: { x: number; y: number }, marks: OutputMarks): LinkHit | undefined {
  const row = topOf(on) + cell.y;
  const lines = linesInSight(on).filter((line) => row >= line.row && row < line.row + line.parts.length);
  return lines.flatMap((line) => {
    const index = indexAt(on, line, cell);
    return linksIn(line, marks.links()).filter((hit) => hit.start <= index && index < hit.end);
  })[0];
}

function usePress({ sessionId, terminal, marks }: ToolParts, screen: Tools['screen']): (event: Pressed) => void {
  const { link, dialogs } = useShell();
  const open = useOpenLink(sessionId);
  const follow = async (hit: LinkHit): Promise<void> => {
    const [shown] = await targetsOf(link, [hit], await contextOf(link, sessionId, marks.folder()));
    if (shown) await open(shown);
    else dialogs.notice(`File unavailable: ${hit.uri}`, 'error');
  };
  const opened = (event: Pressed): void => {
    const drawn = terminal();
    const on = screen();
    if (!drawn || !on) return;
    const hit = linkAt(on, { x: event.x - drawn.screenX, y: event.y - drawn.screenY }, marks);
    if (hit) void follow(hit).catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };
  const pressed = useRef('');
  return (event) => {
    const cell = `${event.x}:${event.y}`;
    // Released elsewhere it was a selection, which is the mouse's own.
    if (event.type === 'up' && pressed.current === cell) opened(event);
    pressed.current = event.type === 'down' && event.button === LEFT_BUTTON ? cell : '';
  };
}

/** Where the history is, over the top right corner. */
function HistoryLine({ place }: Readonly<{ place: string }>): ReactNode {
  const theme = useTheme();
  return (
    <box position="absolute" top={0} right={0} height={1} zIndex={20} backgroundColor={theme.raised}>
      <text fg={theme.warning} wrapMode="none">
        {` History · ${place} · / find · esc back `}
      </text>
    </box>
  );
}

function Bar({ parts, tools }: Readonly<{ parts: ToolParts; tools: Tools }>): ReactNode {
  const { sessionId, focused, marks } = parts;
  const { mode, away, setAway, place, screen, find, opened, move, leave } = tools;
  const open = useOpenLink(sessionId);
  const page = (direction: 1 | -1): void => {
    move(direction > 0 ? 'page-down' : 'page-up');
    // The current match may now be where the bar stands, or no longer.
    find.refresh();
  };
  if (mode === 'scroll') return <HistoryLine place={place} />;
  if (mode === 'find') return <FindLine sessionId={sessionId} find={find} focused={focused && !away} opened={opened} take={() => setAway(false)} close={leave} page={page} />;
  if (mode !== 'links') return null;
  return (
    <LinkList
      sessionId={sessionId}
      screen={screen}
      marks={marks}
      focused={focused}
      close={leave}
      open={(shown) => {
        leave();
        void open(shown);
      }}
    />
  );
}

export function useTerminalTools(parts: ToolParts): TerminalTools {
  const tools = useModes(parts);
  useToolCommands(parts, tools);
  useAskSelection(parts.front, parts.sessionId, () => selectedOf(parts.terminal()));
  useScrollKeys(parts.focused, tools);
  useBackAtLive(parts, tools);
  const press = usePress(parts, tools.screen);
  const latest = useRef(tools);
  latest.current = tools;
  const typed = (): void => {
    const { screen, mode, setMode } = latest.current;
    const on = screen();
    if (on && on.position().offset > 0) scroll(on, 'bottom');
    if (mode === 'scroll') setMode('off');
  };
  const taken = (): void => {
    const { mode, setAway, setMode } = latest.current;
    if (mode === 'find') setAway(true);
    if (mode === 'links') setMode('off');
  };
  const holdsKeys = (tools.mode === 'find' && !tools.away) || tools.mode === 'links';
  return { holdsKeys, bar: <Bar parts={parts} tools={tools} />, typed, taken, press };
}
