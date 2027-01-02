// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open-board.ts — what runs while a board is shown: reading it or taking in what changed since, following what others
// change, the notices, and remembering where the view was, on this device.
import type { BoardInfo } from '../../../../../shared/src/workboard/types';
import type { WorkboardHost } from '../host';
import type { View } from './engine/camera';
import { Engine } from './engine/engine';
import { heldBoard, type Held } from './held';
import type { Kit } from './kit';
import type { Notice } from './model/store';
import { arrived } from './session/arrivals';
import { Assets } from './session/assets';
import { tell } from './session/select';
import { createUi } from './session/state';
import { endWriting, staleWords } from './session/writing';

const counted = (count: number): string => (count === 1 ? '1 element' : `${count} elements`);
const viewKey = (boardId: string): string => `workboard-view:${boardId}`;

export interface Shown {
  kit: Kit;
  held: Held;
}

export function makeShown(host: WorkboardHost, projectId: string, board: BoardInfo, focus: () => void): Shown {
  const held = heldBoard(host, projectId, board);
  const { store } = held;
  const ui = createUi();
  ui.setState({ conflict: held.conflict });
  return { held, kit: { projectId, host, store, engine: new Engine(store.doc), ui, assets: new Assets(host, projectId), focus } };
}

function savedView(boardId: string): View | null {
  try {
    const value = JSON.parse(localStorage.getItem(viewKey(boardId)) ?? 'null') as Partial<View> | null;
    return value && typeof value.x === 'number' && typeof value.y === 'number' && typeof value.z === 'number' ? { x: value.x, y: value.y, z: value.z } : null;
  } catch {
    return null;
  }
}

function notice(kit: Kit, said: Notice): void {
  if (said.kind === 'error') tell(kit, said.message);
  else if (said.kind === 'skipped') tell(kit, `Changed by someone else since, and left as it is: ${counted(said.count)}.`);
  else if (!staleWords(kit, said.ids, said.ops)) tell(kit, 'Someone else changed this meanwhile: your change was not made.');
}

/** What is chosen stays chosen only while it is there. */
function pruneSelection(kit: Kit): void {
  const { selection } = kit.ui.getState();
  const there = [...selection].filter((id) => kit.store.doc.get(id));
  if (there.length !== selection.size) kit.ui.setState({ selection: new Set(there) });
}

function look(kit: Kit, held: Held): void {
  kit.engine.setPaper(kit.store.board.paper);
  const view = held.view ?? savedView(kit.store.board.id);
  if (view) kit.engine.show(view);
  else kit.engine.fit(undefined, { margin: 64 });
}

/** A board read before is shown at once, and then takes in what changed while it was away. */
async function load(kit: Kit, held: Held): Promise<void> {
  const { sync } = kit.store;
  if (sync.isLoaded) {
    look(kit, held);
    sync.refresh();
    return;
  }
  await sync.load();
  look(kit, held);
}

function remember({ kit, held }: Shown): void {
  endWriting(kit);
  if (!kit.store.sync.isLoaded) return;
  held.view = kit.engine.view;
  localStorage.setItem(viewKey(kit.store.board.id), JSON.stringify(held.view));
}

function follow({ kit, held }: Shown): (() => void)[] {
  const { store, host, engine, projectId } = kit;
  held.hear = (said) => notice(kit, said);
  for (const said of held.missed.splice(0)) held.hear(said);
  // A window that closes takes no view away first.
  const leaving = (): void => remember({ kit, held });
  window.addEventListener('pagehide', leaving);
  return [
    () => window.removeEventListener('pagehide', leaving),
    store.doc.changed.on((change) => {
      pruneSelection(kit);
      arrived(kit, change);
    }),
    store.changed.on(() => engine.setPaper(store.board.paper)),
    host.subscribe((change) => {
      if (change.projectId === projectId && change.boardId === store.board.id) store.sync.behind(change.rev);
    }),
  ];
}

/** Shows a board; the answer takes it away, and keeps what is to be found again. */
export function openBoard(shown: Shown, whenLoaded: () => void): () => void {
  const { kit, held } = shown;
  const stops = follow(shown);
  void load(kit, held).then(whenLoaded);
  return () => {
    remember(shown);
    held.conflict = kit.ui.getState().conflict;
    held.hear = null;
    for (const stop of stops) stop();
  };
}
