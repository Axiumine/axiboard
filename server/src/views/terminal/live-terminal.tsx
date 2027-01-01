// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live terminal of a session, and those split beside it: a layout of panes, one alone to start with. Every key goes
// to the program of the pane in front; splitting and the rest are commands (pane-commands.ts). The menu of a session
// asks for the same through the target (focusOn.split).
import { useCommands, useOpenMenu } from '../../ui/command-registry';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import { clicked, pressed } from '../../ui/mouse';
import { PaneBoard } from '../../ui/pane-board';
import { paneCommands } from '../../ui/pane-commands';
import { useTheme } from '../../ui/theme';
import { useEffect, useRef, type ReactNode } from 'react';
import { usePanes, type Panes } from './pane-state';
import type { PaneControls } from '../../ui/pane-commands';
import { plainTarget } from '../../ui/tabs-model';
import { PaneNote } from '../alerts/resume-card';
import { SessionTerminal } from './session-terminal';

interface TitleProps {
  readonly name: string;
  readonly front: boolean;
  readonly onPress: () => void;
  readonly onMenu: () => void;
  readonly onMaximize: () => void;
  readonly onClose: () => void;
}

/** The line over a pane of a split: its session, and the buttons for the mouse. The Session Overview's dock has it too. */
export function PaneTitle({ name, front, onPress, onMenu, onMaximize, onClose }: TitleProps): ReactNode {
  const theme = useTheme();
  const color = front ? theme.selectedText : theme.muted;
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={front ? theme.selected : theme.surface} onMouseDown={pressed(onPress, onMenu)}>
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" truncate fg={color}>
          {`${front ? '▸' : ' '} ${name}`}
        </text>
      </box>
      <text flexShrink={0} fg={color} onMouseDown={clicked(onMaximize)}>
        {' ⤢ '}
      </text>
      <text flexShrink={0} fg={color} onMouseDown={clicked(onClose)}>
        {' ✕ '}
      </text>
    </box>
  );
}

const titleOfPane = (panes: Panes, session: string): string => (panes.maximized ? `${panes.name(session)} (maximized, ${panes.count} panes)` : panes.name(session));

const ASKED: Readonly<Record<string, (controls: PaneControls) => void>> = {
  right: (controls) => controls.split('right'),
  down: (controls) => controls.split('down'),
  add: (controls) => controls.add(),
  remove: (controls) => controls.close(),
  maximize: (controls) => controls.maximize(),
};

/** What the menu of a session asked of its split, done once: the target then says it no more. */
function useAsked(target: ViewTarget, controls: PaneControls): void {
  const { navigation } = useShell();
  const latest = useRef({ target, controls, navigation });
  latest.current = { target, controls, navigation };
  const { focusOn } = target;
  useEffect(() => {
    const run = ASKED[focusOn?.['split'] ?? ''];
    if (!run) return;
    latest.current.navigation.follow(plainTarget(latest.current.target));
    run(latest.current.controls);
  }, [focusOn]);
}

export function LiveTerminal({ target, focused }: ViewProps): ReactNode {
  const panes = usePanes(target);
  const openMenu = useOpenMenu();
  useCommands(paneCommands(panes.controls, panes.count));
  useAsked(target, panes.controls);
  const pane = (session: string): ReactNode => {
    const front = session === panes.front;
    const toFront = (): void => panes.toFront(session);
    return (
      <>
        {panes.count > 1 ? <PaneTitle name={titleOfPane(panes, session)} front={front} onPress={toFront} onMenu={() => openMenu({ sessionId: session })} onMaximize={() => panes.maximize(session)} onClose={() => panes.close(session)} /> : null}
        <SessionTerminal sessionId={session} front={front} focused={focused && front} onPress={toFront} onResumed={(to) => panes.resumed(session, to)} />
        {/* The note of the session in front floats over the page (alerts/over-page.tsx). */}
        {front ? null : <PaneNote sessionId={session} onPress={toFront} />}
      </>
    );
  };
  return <PaneBoard tree={panes.tree} front={panes.front} maximized={panes.maximized} pane={pane} onResize={panes.save} onMeasure={panes.measured} />;
}
