// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live terminal of a session, and those split beside it: a layout of panes, one alone to start with. Every key goes
// to the program of the pane in front; splitting and the rest are commands (pane-commands.ts).
import { useCommands } from '../../ui/command-registry';
import type { ViewProps } from '../../ui/contract';
import { PaneBoard } from '../../ui/pane-board';
import { paneCommands } from '../../ui/pane-commands';
import { useTheme } from '../../ui/theme';
import type { ReactNode } from 'react';
import { usePanes, type Panes } from './pane-state';
import { SessionTerminal } from './session-terminal';

interface TitleProps {
  readonly name: string;
  readonly front: boolean;
  readonly onPress: () => void;
  readonly onMaximize: () => void;
  readonly onClose: () => void;
}

/** A click on a button is the button's alone: the title around it would take the pane to the front. */
const button =
  (run: () => void) =>
  (event: { readonly stopPropagation: () => void }): void => {
    event.stopPropagation();
    run();
  };

/** The line over a pane of a split: its session, and the buttons for the mouse. */
function PaneTitle({ name, front, onPress, onMaximize, onClose }: TitleProps): ReactNode {
  const theme = useTheme();
  const color = front ? theme.selectedText : theme.muted;
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={front ? theme.selected : theme.surface} onMouseDown={onPress}>
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" truncate fg={color}>
          {`${front ? '▸' : ' '} ${name}`}
        </text>
      </box>
      <text flexShrink={0} fg={color} onMouseDown={button(onMaximize)}>
        {' ⤢ '}
      </text>
      <text flexShrink={0} fg={color} onMouseDown={button(onClose)}>
        {' ✕ '}
      </text>
    </box>
  );
}

const titleOfPane = (panes: Panes, session: string): string => (panes.maximized ? `${panes.name(session)} (maximized, ${panes.count} panes)` : panes.name(session));

export function LiveTerminal({ target, focused }: ViewProps): ReactNode {
  const panes = usePanes(target);
  useCommands(paneCommands(panes.controls, panes.count));
  const pane = (session: string): ReactNode => {
    const front = session === panes.front;
    const toFront = (): void => panes.toFront(session);
    return (
      <>
        {panes.count > 1 ? <PaneTitle name={titleOfPane(panes, session)} front={front} onPress={toFront} onMaximize={() => panes.maximize(session)} onClose={() => panes.close(session)} /> : null}
        <SessionTerminal sessionId={session} front={front} focused={focused && front} onPress={toFront} onResumed={(to) => panes.resumed(session, to)} />
      </>
    );
  };
  return <PaneBoard tree={panes.tree} front={panes.front} maximized={panes.maximized} pane={pane} onResize={panes.save} />;
}
