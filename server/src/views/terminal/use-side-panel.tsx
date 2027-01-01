// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the panel of a session is beside its terminal, over it or only told of, and who has the keyboard. The panel
// never takes it from the terminal by itself, and what it was given to stays in front of it: a change that arrives
// while a file is typed in only says so. On a wide box it stands beside, as wide as the user left it; on a narrow one a
// line says there is something, and the command shows it over the terminal, whose size stays.
import type { BoxRenderable, MouseEvent } from '@opentui/core';
import { useRef, useState, type ReactNode } from 'react';
import { basename } from 'node:path';
import { ask, closePanel, diffsOf, dropHeld, sessionShows, showHeld, useShows, type Asked, type ShownFile } from '../../ui/agent-shows';
import { useCommands } from '../../ui/command-registry';
import { titleOf, type CommandId } from '../../ui/commands';
import { useShell } from '../../ui/hooks';
import type { Command } from '../../ui/palette-model';
import { preference, usePreference } from '../../ui/preferences';
import { useKeysOf } from '../../ui/prefix';
import { useTheme } from '../../ui/theme';
import { LEAST } from './attachment';
import { SidePanel, type PanelContent } from './side-panel';

/** From so many columns the box has room for the panel beside the terminal. */
export const BESIDE_FROM = 100;
const LEAST_PANEL = 40;
const STEP = 0.05;

/** The panel's part of the box, as the desktop keeps its width. */
export const PANEL_SHARE = preference<number>('panel.share', 0.45, (stored) => (typeof stored === 'number' && stored > 0 && stored < 1 ? stored : undefined));

interface PanelParts {
  readonly sessionId: string;
  readonly front: boolean;
  readonly focused: boolean;
}

interface PanelState {
  /** The panel has the keyboard, not the terminal. */
  readonly keys: boolean;
  /** The line over the terminal that says there is something to see. */
  readonly banner: ReactNode;
  readonly panel: ReactNode;
  /** The terminal was pressed, or one of its tools run. */
  readonly toTerminal: () => void;
}

interface Waiting {
  readonly asked: Pick<Asked, 'label'> | null;
  readonly changes: number;
  readonly files: number;
}

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What the line says, or null with nothing out of sight. */
export function bannerText({ asked, changes, files }: Waiting, shown: boolean): string | null {
  if (asked) return `↗ Asks to show ${asked.label}`;
  if (shown) return null;
  if (changes) return `± ${counted(changes, 'proposed change')}`;
  return files ? `▤ ${counted(files, 'opened file')}` : null;
}

function Banner({ text }: Readonly<{ text: string }>): ReactNode {
  const theme = useTheme();
  const how = useKeysOf('terminal-panel');
  return (
    // The whole row: what is not cleared of it would read as part of the line.
    <box position="absolute" top={0} left={0} width="100%" height={1} zIndex={15} backgroundColor={theme.raised}>
      <text fg={theme.warning} wrapMode="none">{` ${text} · ${how} `}</text>
    </box>
  );
}

/** What the line says of the files that wait for the terminal to be quiet. */
function heldAsk(held: readonly ShownFile[]): Pick<Asked, 'label'> | null {
  const [first] = held;
  if (!first) return null;
  return { label: held.length === 1 ? basename(first.filePath) : counted(held.length, 'file') };
}

interface Facts extends Waiting {
  readonly asked: Asked | null;
  readonly held: readonly ShownFile[];
  /** There is something to draw in the panel. */
  readonly has: boolean;
  readonly closed: boolean;
}

function useFacts(sessionId: string): Facts {
  const { link } = useShell();
  const shows = useShows(link);
  const { files, asked, closed, held } = sessionShows(shows, sessionId);
  const changes = diffsOf(shows, sessionId).length;
  return { asked, closed, held, changes, files: files.length, has: changes > 0 || files.length > 0 };
}

interface Visibility {
  readonly keys: boolean;
  readonly shown: boolean;
  /** Once drawn it stays, out of sight, with what is typed in it. */
  readonly drawn: boolean;
  readonly show: PanelContent;
  /** What has the keyboard from now, or null for the terminal. */
  readonly hold: (content: PanelContent | null) => void;
}

/** What the user gave the keyboard to, while it is there and its box is in front. */
function useHeld(facts: Facts, front: boolean): readonly [PanelContent | null, Visibility['hold']] {
  const [held, hold] = useState<PanelContent | null>(null);
  const there = held !== null && front && (held === 'changes' ? facts.changes : facts.files) > 0;
  // With what it was given for gone, or another pane in front, the keyboard does not move to what else is there, nor
  // come back by itself: a key meant for a program would answer a change.
  if (held !== null && !there) hold(null);
  return [there ? held : null, hold];
}

interface At {
  readonly front: boolean;
  /** The box has room for the panel beside the terminal. */
  readonly beside: boolean;
}

/** Beside the terminal with no key of its own: where there is room, and it was not closed. */
const standsBeside = ({ has, closed }: Facts, { front, beside }: At): boolean => has && front && beside && !closed;

/** Who sees the panel and who types in it: it has the keyboard only after the user gave it. */
function useVisibility(facts: Facts, at: At): Visibility {
  const [held, hold] = useHeld(facts, at.front);
  const [drawn, setDrawn] = useState(false);
  if (!facts.has && drawn) setDrawn(false);
  const show = held ?? (facts.changes ? 'changes' : 'files');
  const keys = held !== null;
  const shown = keys || standsBeside(facts, at);
  if (shown && !drawn) setDrawn(true);
  return { keys, shown, drawn, show, hold };
}

interface Width {
  /** The box has room for the panel beside the terminal. */
  readonly beside: boolean;
  /** The columns of the panel beside the terminal. */
  readonly columns: number;
  readonly resize: (columns: number) => void;
  readonly step: (by: number) => void;
}

/** The terminal keeps the least a program can run in, and the line between. */
function usePanelWidth(width: number): Width {
  const [share, setShare] = usePreference(PANEL_SHARE);
  const fit = (columns: number): number => Math.max(LEAST_PANEL, Math.min(width - LEAST.cols - 1, columns));
  const columns = fit(Math.round(width * share));
  const resize = (wanted: number): void => setShare(fit(wanted) / width);
  return { beside: width >= BESIDE_FROM, columns, resize, step: (by) => resize(columns + Math.round(width * STEP) * by) };
}

interface Hold {
  readonly facts: Facts;
  readonly seen: Visibility;
  readonly size: Width;
}

/** Who has the keyboard after the panel's command: the panel, or the terminal again. */
function toggled({ changes }: Facts, { keys, show }: Visibility): PanelContent | null {
  // From the files, with a change waiting behind them, it goes to the change.
  if (keys && show === 'files' && changes) return 'changes';
  return keys ? null : show;
}

/** The commands of the panel, offered by the box in front. */
function usePanelCommands({ sessionId, front }: PanelParts, { facts, seen, size }: Hold): void {
  const { link, navigation, dialogs } = useShell();
  const { has, asked, held } = facts;
  const toggle = (): void => {
    if (asked) {
      ask(link, sessionId, null);
      navigation.open(asked.viewId, asked.target);
    } else if (held.length) {
      showHeld(link, sessionId);
      seen.hold('files');
    } else if (has) {
      closePanel(link, sessionId, false);
      seen.hold(toggled(facts, seen));
    } else dialogs.notice('Nothing to show beside the terminal.');
  };
  const close = (): void => {
    ask(link, sessionId, null);
    dropHeld(link, sessionId);
    closePanel(link, sessionId);
    seen.hold(null);
  };
  const command = (id: CommandId, run: () => void): Command => ({ id, label: titleOf(id), group: 'Session', run });
  const sizes = [command('terminal-panel-wider', () => size.step(1)), command('terminal-panel-narrower', () => size.step(-1))];
  useCommands(front ? [command('terminal-panel', toggle), ...(has || asked || held.length ? [command('terminal-panel-close', close)] : []), ...(has && size.beside ? sizes : [])] : []);
}

interface FrameProps {
  readonly beside: boolean;
  readonly shown: boolean;
  readonly keys: boolean;
  readonly size: Width;
  readonly onPress: () => void;
  readonly children: ReactNode;
}

/** Beside the terminal, with a line the mouse drags, or over the whole of it. */
function Frame({ beside, shown, keys, size, onPress, children }: FrameProps): ReactNode {
  const theme = useTheme();
  const box = useRef<BoxRenderable>(null);
  const drag = (event: MouseEvent): void => {
    if (box.current) size.resize(box.current.screenX + box.current.width - event.x - 1);
  };
  const place = beside ? { width: size.columns + 1, flexShrink: 0 } : { position: 'absolute' as const, top: 0, left: 0, width: '100%' as const, height: '100%' as const, zIndex: 25, backgroundColor: theme.background };
  return (
    <box ref={box} visible={shown} flexDirection="row" {...place} onMouseDown={onPress}>
      {/* A press on the line only drags it: the keyboard stays where it is. */}
      <box visible={beside} width={1} flexShrink={0} border={['left']} borderColor={keys ? theme.accent : theme.border} onMouseDown={(event) => event.stopPropagation()} onMouseDrag={drag} />
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        {children}
      </box>
    </box>
  );
}

export function useSidePanel(parts: PanelParts, width: number): PanelState {
  const { sessionId, front, focused } = parts;
  const facts = useFacts(sessionId);
  const size = usePanelWidth(width);
  const seen = useVisibility(facts, { front, beside: size.beside });
  usePanelCommands(parts, { facts, seen, size });
  const { keys, shown, drawn, show, hold } = seen;
  const toTerminal = (): void => hold(null);
  // A change behind the files is out of sight.
  const said = { ...facts, asked: facts.asked ?? heldAsk(facts.held) };
  const text = front ? bannerText(said, shown && (show === 'changes' || !facts.changes)) : null;
  return {
    keys,
    banner: text === null ? null : <Banner text={text} />,
    panel: drawn ? (
      <Frame key="panel" beside={size.beside} shown={shown} keys={keys} size={size} onPress={() => hold(show)}>
        <SidePanel sessionId={sessionId} show={show} focused={focused && keys} leave={toTerminal} />
      </Frame>
    ) : null,
    toTerminal,
  };
}
