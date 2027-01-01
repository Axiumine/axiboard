// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panes of the terminal view: the saved layout of the session it shows and what changes them. The session the view is
// about is the pane in front: another pane taken to the front is followed (Navigation.follow), so the tabs, the palette
// and the actions of the session in front are of it.
import { sessionTitle, type Folder } from '@axiboard/shared/session-rows';
import { removeTile, splitTile, tileIds, tileNeighbor } from '@axiboard/shared/tile-layout';
import type { TileNode, TileSide, TileStore } from '@axiboard/shared/tile-layout-types';
import { randomUUID } from 'node:crypto';
import { useRef, useState } from 'react';
import { attempt } from '../../ui/attempt';
import type { ViewTarget } from '../../ui/contract';
import { useLoaded, useShell, type Shell } from '../../ui/hooks';
import type { PaneControls, SplitDirection } from '../../ui/pane-commands';
import { nudged, siblingsOf } from '../../ui/pane-geometry';
import { useLayouts } from '../../ui/pane-layouts';
import { sessionsOf } from '../../ui/sidebar-model';
import { sessionOf } from '../../ui/target';
import { askBeside } from './pane-split';

export interface Panes {
  readonly tree: TileNode;
  readonly front: string;
  /** How many sessions the layout holds. */
  readonly count: number;
  /** The pane in front is alone on screen. */
  readonly maximized: boolean;
  readonly controls: PaneControls;
  readonly name: (session: string) => string;
  readonly toFront: (session: string) => void;
  readonly save: (tree: TileNode | null) => void;
  readonly close: (session: string) => void;
  readonly maximize: (session: string) => void;
  /** A session was resumed and has a new id. */
  readonly resumed: (from: string, to: string) => void;
}

interface Acting {
  readonly target: ViewTarget;
  readonly shell: Shell;
  readonly layouts: TileStore;
  /** The session of the target: its layout is the one on screen. */
  readonly front: string;
  readonly setMaximized: (next: (was: boolean) => boolean) => void;
}

/** Any area: only its proportions say which pane touches which. */
const UNIT = { x: 0, y: 0, width: 1, height: 1 };

/** The layout that holds the session, else one pane of it, with the id to save it under. */
function layoutFor(layouts: TileStore, session: string): { id: string; tree: TileNode } {
  return layouts.layoutOf(session) ?? { id: `panes-${randomUUID()}`, tree: { session } };
}

/** The shell knows the project and the folder of the session (ui/complete-target.ts). */
function toFront({ front, shell }: Acting, session: string): void {
  if (session !== front) shell.navigation.follow({ sessionId: session });
}

async function split(now: () => Acting, direction: SplitDirection): Promise<void> {
  const { layouts, front, target, shell } = now();
  const shown = tileIds(layoutFor(layouts, front).tree);
  const added = await askBeside(shell.link, shell.dialogs, { title: `Split ${direction}: with which session?`, shown, beside: front, target });
  if (added === null) return;
  // Read again: while the user chose, the layout may have changed, and a new session may have got its own id.
  const after = now();
  const { id, tree } = layoutFor(after.layouts, after.front);
  after.layouts.set(id, splitTile(tree, after.front, added.sessionId, { direction }));
  after.shell.navigation.follow(added);
  after.setMaximized(() => false);
}

function close(acting: Acting, session: string): void {
  const { layouts, front, setMaximized } = acting;
  const { id, tree } = layoutFor(layouts, front);
  // Once, for the pane that takes its place: the only pane has none, and stays.
  for (const next of siblingsOf(tree, session).slice(0, 1)) {
    // The keys stay where they are; when their pane is the one that goes, its sibling gets them.
    if (session === front) toFront(acting, next);
    layouts.set(id, removeTile(tree, session));
    setMaximized(() => false);
  }
}

function maximize(acting: Acting, session: string): void {
  toFront(acting, session);
  acting.setMaximized((was) => session !== acting.front || !was);
}

function focus(acting: Acting, side: TileSide): void {
  const next = tileNeighbor(layoutFor(acting.layouts, acting.front).tree, UNIT, acting.front, side);
  if (next !== null) toFront(acting, next);
}

function resize({ layouts, front }: Acting, side: TileSide): void {
  const { id, tree } = layoutFor(layouts, front);
  layouts.set(id, nudged(tree, front, side));
}

/** The shell keeps the layout's pane for a renamed session (use-places.ts); a resume is not told of as a rename. */
function resumed({ layouts, front, target, shell }: Acting, from: string, to: string): void {
  layouts.rekey(from, to);
  if (from === front) shell.navigation.follow({ ...target, sessionId: to });
}

const controlsOf = (now: () => Acting): PaneControls => ({
  split: (direction) => void attempt(now().shell.dialogs, () => split(now, direction)),
  close: () => close(now(), now().front),
  maximize: () => maximize(now(), now().front),
  focus: (side) => focus(now(), side),
  resize: (side) => resize(now(), side),
});

/** The sessions, for the names over the panes: one alone has no name to show. */
function useFolders(many: boolean): readonly Folder[] {
  const read = useLoaded(many ? 'pane-sessions' : 'pane-alone', (link) => (many ? link.request('get-projects', false) : Promise.resolve([])), ['projects-changed', 'session-detected', 'session-forked']);
  return read.data ?? [];
}

export function usePanes(target: ViewTarget): Panes {
  const front = sessionOf(target);
  const shell = useShell();
  const layouts = useLayouts();
  const { tree } = layoutFor(layouts, front);
  const ids = tileIds(tree);
  const [maximized, setMaximized] = useState(false);
  const folders = useFolders(ids.length > 1);
  const acting: Acting = { target, shell, layouts, front, setMaximized };
  const latest = useRef(acting);
  latest.current = acting;
  return {
    tree,
    front,
    count: ids.length,
    maximized,
    controls: controlsOf(() => latest.current),
    name: (session) => {
      const found = sessionsOf({ folders }).find((one) => one.sessionId === session);
      return found ? sessionTitle(found) : 'Session';
    },
    toFront: (session) => toFront(acting, session),
    save: (next) => layouts.set(layoutFor(layouts, front).id, next),
    close: (session) => close(acting, session),
    maximize: (session) => maximize(acting, session),
    resumed: (from, to) => resumed(acting, from, to),
  };
}
