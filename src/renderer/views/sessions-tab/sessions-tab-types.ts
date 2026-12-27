// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions tab's parts hand to each other (sessions-tab.ts puts them together).
import type { SessionsTabMode } from './SessionsBar';

export interface TabSession { sessionId: string; archived?: number | boolean; [key: string]: unknown }

export interface TerminalEntry {
  session?: TabSession;
  closed?: boolean;
  shadow?: unknown;
}

export interface TabProject { id: string; name: string; [key: string]: unknown }

export type ProjectOrId = TabProject | string | null | undefined;

export interface RunningWork {
  sessions: TabSession[];
  tasks: never[];
  busy: TabSession[];
}

export interface Rect { x: number; y: number; width: number; height: number }

export interface ViewPopover {
  pop: HTMLElement;
  panel: HTMLElement;
  anchor: HTMLElement;
}

/** The tab's state, as the classic script's object (other code and tests read it). */
export interface SessionsTabState {
  modes: Map<string, SessionsTabMode>; // projectId -> 'chat' | 'terminal' | 'cards'
  bar: HTMLElement | null; // #sessions-bar once built
  viewPopover: ViewPopover | null; // the "Filter & view" popover while it is open
  dragId: string | null; // the session being dragged towards the split
  armedRow: HTMLElement | null; // a drawer's row made draggable for the press under way
}
