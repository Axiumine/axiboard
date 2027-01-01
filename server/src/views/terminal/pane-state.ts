// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panes of the terminal view: the saved layout of the session it shows and what changes them. The session the view is
// about is the pane in front: another pane taken to the front is followed (Navigation.follow), so the tabs, the palette
// and the actions of the session in front are of it.
import { sessionTitle, type Folder } from '@axiboard/shared/session-rows';
import { removeTile, tileIds, tileNeighbor } from '@axiboard/shared/tile-layout';
import type { TileNode, TileSide, TileStore } from '@axiboard/shared/tile-layout-types';
import { useContext, useRef, useState, type RefObject } from 'react';
import { attempt } from '../../ui/attempt';
import type { ViewTarget } from '../../ui/contract';
import { useLoaded, useShell, type Shell } from '../../ui/hooks';
import { askWay, type PaneControls, type SplitDirection, type Way } from '../../ui/pane-commands';
import { evened, nudged, siblingsOf, splitFits, usualSide, type Size } from '../../ui/pane-geometry';
import { layoutFor, splitBeside, useLayouts } from '../../ui/pane-layouts';
import { PreferencesContext, type Preferences } from '../../ui/preferences';
import { sessionsOf } from '../../ui/sidebar-model';
import { sessionOf } from '../../ui/target';
import { LEAST } from './attachment';
import { forgetEnded } from './launch-memory';
import { askAdd, askSplit, type Beside } from './pane-split';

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
  /** The room the panes have on screen. */
  readonly measured: (room: Size) => void;
}

interface Acting {
  readonly target: ViewTarget;
  readonly shell: Shell;
  readonly layouts: TileStore;
  readonly preferences: Preferences;
  /** The session of the target: its layout is the one on screen. */
  readonly front: string;
  readonly setMaximized: (next: (was: boolean) => boolean) => void;
  readonly room: RefObject<Size>;
}

/** Any area: only its proportions say which pane touches which. */
const UNIT = { x: 0, y: 0, width: 1, height: 1 };

/** The smallest pane of a split: what a terminal needs, and the line with its name over it. */
const LEAST_PANE: Size = { width: LEAST.cols, height: LEAST.rows + 1 };

/** Where a new pane beside the one in front goes; null when the user leaves a split that does not fit. */
function wayFor({ layouts, front, shell, room }: Acting, side: SplitDirection): Promise<Way | null> {
  const { tree } = layoutFor(layouts, front);
  const fits = (one: SplitDirection): boolean => splitFits(tree, front, one, { room: room.current, least: LEAST_PANE });
  return askWay(shell.dialogs, side, { fits, needs: `${LEAST.cols}×${LEAST.rows}` });
}

/** The shell knows the project and the folder of the session (ui/complete-target.ts). */
function toFront({ front, shell }: Acting, session: string): void {
  if (session !== front) shell.navigation.follow({ sessionId: session });
}

/** Puts a session beside the one in front, and goes to it. */
function place(now: () => Acting, added: Beside, way: Way): void {
  const { layouts, front, shell, setMaximized } = now();
  splitBeside(layouts, { beside: front, added: added.sessionId, direction: way });
  shell.navigation.follow(added);
  setMaximized(() => way === 'maximized');
}

async function split(now: () => Acting, side: SplitDirection): Promise<void> {
  const { front, target, shell, preferences } = now();
  let way: Way = side;
  // Asked once the session is chosen, and before anything is started.
  const ask = async (): Promise<Way | null> => {
    const found = await wayFor(now(), side);
    way = found ?? way;
    return found;
  };
  const added = await askSplit(shell, preferences, { title: `Split ${side}: with which session?`, beside: front, target, side, way: ask });
  // Placed on what is there by then: while the user chose, the layout may have changed, and a new session may have got its own id.
  if (added) place(now, added, way);
}

async function add(now: () => Acting): Promise<void> {
  const { layouts, front, target, shell } = now();
  const added = await askAdd(shell, { shown: tileIds(layoutFor(layouts, front).tree), target });
  if (!added) return;
  const acting = now();
  const way = await wayFor(acting, usualSide(layoutFor(acting.layouts, acting.front).tree, acting.front));
  if (way) place(now, added, way);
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
    void forgetEnded(acting.shell.link, session);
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

function even({ layouts, front }: Acting): void {
  const { id, tree } = layoutFor(layouts, front);
  layouts.set(id, evened(tree));
}

const controlsOf = (now: () => Acting): PaneControls => ({
  split: (direction) => void attempt(now().shell.dialogs, () => split(now, direction)),
  add: () => void attempt(now().shell.dialogs, () => add(now)),
  even: () => even(now()),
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
  const preferences = useContext(PreferencesContext);
  const { tree } = layoutFor(layouts, front);
  const ids = tileIds(tree);
  const [maximized, setMaximized] = useState(false);
  const folders = useFolders(ids.length > 1);
  const room = useRef<Size>({ width: 0, height: 0 });
  const acting: Acting = { target, shell, layouts, preferences, front, setMaximized, room };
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
    measured: (size) => {
      room.current = size;
    },
  };
}
