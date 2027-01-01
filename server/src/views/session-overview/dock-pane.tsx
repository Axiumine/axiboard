// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session docked beside the cards: the line of a pane of a split over its live terminal.
import type { ReactNode } from 'react';
import { PaneNote } from '../alerts/resume-card';
import { PaneTitle } from '../terminal/live-terminal';
import { SessionTerminal } from '../terminal/session-terminal';

export interface DockPaneProps {
  readonly sessionId: string;
  readonly name: string;
  readonly front: boolean;
  readonly focused: boolean;
  readonly onPress: () => void;
  readonly onMenu: () => void;
  readonly onMaximize: () => void;
  readonly onRemove: () => void;
  readonly onResumed: (sessionId: string) => void;
}

export function DockPane({ sessionId, name, front, focused, onPress, onMenu, onMaximize, onRemove, onResumed }: DockPaneProps): ReactNode {
  return (
    <>
      <PaneTitle name={name} front={front} onPress={onPress} onMenu={onMenu} onMaximize={onMaximize} onClose={onRemove} />
      <SessionTerminal sessionId={sessionId} front={front} focused={focused} onPress={onPress} onResumed={onResumed} card />
      {front ? null : <PaneNote sessionId={sessionId} onPress={onPress} />}
    </>
  );
}
