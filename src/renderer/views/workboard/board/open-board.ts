// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open-board.ts — what runs while a board is open: reading it, following what others change, the notices, and remembering
// where the view was, on this device.
import type { BoardInfo } from '../../../../../shared/src/workboard/types';
import type { WorkboardHost } from '../host';
import type { View } from './engine/camera';
import { Engine } from './engine/engine';
import type { Kit } from './kit';
import { BoardStore, type Notice } from './model/store';
import { arrived } from './session/arrivals';
import { Assets } from './session/assets';
import { tell } from './session/select';
import { createUi } from './session/state';
import { endWriting, staleWords } from './session/writing';

const counted = (count: number): string => (count === 1 ? '1 element' : `${count} elements`);
const viewKey = (boardId: string): string => `workboard-view:${boardId}`;

export function makeKit(host: WorkboardHost, projectId: string, board: BoardInfo, focus: () => void): Kit {
  const store = new BoardStore({ host, projectId, board });
  return { projectId, host, store, engine: new Engine(store.doc), ui: createUi(), assets: new Assets(host, projectId), focus };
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

async function load(kit: Kit): Promise<void> {
  await kit.store.sync.load();
  kit.engine.setPaper(kit.store.board.paper);
  const view = savedView(kit.store.board.id);
  if (view) kit.engine.show(view);
  else kit.engine.fit(undefined, { margin: 64 });
}

/** Opens the board of a kit; the answer closes it. */
export function openBoard(kit: Kit, whenLoaded: () => void): () => void {
  const { store, host, engine, projectId } = kit;
  const stops = [
    store.notices.on((said) => notice(kit, said)),
    store.doc.changed.on((change) => {
      pruneSelection(kit);
      arrived(kit, change);
    }),
    store.changed.on(() => engine.setPaper(store.board.paper)),
    host.subscribe((change) => {
      if (change.projectId === projectId && change.boardId === store.board.id) store.sync.behind(change.rev);
    }),
  ];
  let isLoaded = false;
  store.sync.resume();
  void load(kit).then(() => {
    isLoaded = true;
    whenLoaded();
  });
  return () => {
    endWriting(kit);
    if (isLoaded) localStorage.setItem(viewKey(store.board.id), JSON.stringify(engine.view));
    for (const stop of stops) stop();
    void store.sync.close();
  };
}
