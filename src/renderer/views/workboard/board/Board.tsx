// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Board.tsx — the Workboard of a project, all of it: it fills what holds it. Everything outside it is reached through the
// host, so that the same component runs on the computer and in the page of a paired device.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { WorkboardHost } from '../host';
import { KitContext } from './kit';
import { makeKit, openBoard } from './open-board';
import type { Shelf } from './shelf/shelf';
import { useShelf } from './shelf/use-shelf';
import { Stage } from './Stage';

interface OpenProps {
  host: WorkboardHost;
  projectId: string;
  shelf: Shelf;
}

function OpenBoard({ host, projectId, shelf }: Readonly<OpenProps>): ReactElement {
  const surface = useRef<HTMLDivElement>(null);
  const [kit] = useState(() => makeKit(host, projectId, shelf.current, () => surface.current?.focus({ preventScroll: true })));
  const [isLoaded, setLoaded] = useState(false);
  useEffect(() => openBoard(kit, () => setLoaded(true)), [kit]);
  return (
    <KitContext.Provider value={kit}>
      <Stage shelf={shelf} surface={surface} isLoaded={isLoaded} />
    </KitContext.Provider>
  );
}

export function Board({ host, projectId }: Readonly<{ host: WorkboardHost; projectId: string }>): ReactElement {
  const { shelf, error } = useShelf(host, projectId);
  if (!shelf) {
    return (
      <div className="wb-board wb-board-waiting" role="status">
        {error || 'Opening the board…'}
      </div>
    );
  }
  return <OpenBoard key={`${projectId}:${shelf.current.id}`} host={host} projectId={projectId} shelf={shelf} />;
}
