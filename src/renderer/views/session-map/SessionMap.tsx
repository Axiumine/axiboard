// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map: who started whom, who asked which agent, and what came out of it. Over the window's page, or in a window
// of its own; the page of the project opens beside it.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent, MouseEvent, ReactElement } from 'react';
import { seenMap } from '../../../../shared/src/session-map/filters';
import type { MapFilters as Filters, SeenMap } from '../../../../shared/src/session-map/filters';
import { layoutMap } from '../../../../shared/src/session-map/layout';
import type { MapLayout } from '../../../../shared/src/session-map/layout';
import { allOf, chainOf } from '../../../../shared/src/session-map/tree';
import type { MapRoot } from '../../../../shared/src/session-map/tree';
import type { MapNode } from '../../../../shared/src/session-map/types';
import { present } from '../../../common/present';
import { useValue } from '../../state/useStore';
import { elementOf } from '../../ui/event-target';
import { MapCanvas } from './MapCanvas';
import type { Lit } from './MapCanvas';
import { MapDetails } from './MapDetails';
import { MapFilters } from './MapFilters';
import { MapFooter, MapTools } from './MapTools';
import { MapTree } from './MapTree';
import { showMenuAt } from './map-menu';
import { followBeside, openBeside } from './map-open';
import { mapPlace, setMapPlace } from './map-place';
import { useMapKeys } from './use-map-keys';
import { useSessionMap } from './use-session-map';

interface Shown {
  seen: SeenMap;
  layout: MapLayout;
  lit: Lit;
  /** The card chosen, with its tree; none when it is in the map no more. */
  chosen: { root: MapRoot; node: MapNode } | null;
  nodeOf: (id: string) => MapNode | undefined;
}

function useShown(roots: MapRoot[], filters: Filters, chosen: string | null): Shown {
  const seen = useMemo(() => seenMap(roots, filters), [roots, filters]);
  const layout = useMemo(() => layoutMap(seen.roots), [seen]);
  const nodes = useMemo(() => new Map(roots.flatMap((root) => allOf(root.node).map((node) => [node.id, { root, node }] as const))), [roots]);
  const found = (chosen && nodes.get(chosen)) || null;
  const id = found?.node.id ?? null;
  const lit = useMemo(() => ({ chain: id ? chainOf(roots, id) : new Set<string>(), chosen: id }), [roots, id]);
  const nodeOf = useCallback((card: string) => nodes.get(card)?.node, [nodes]);
  return { seen, layout, lit, chosen: found, nodeOf };
}

/** What was clicked: React gives the element, also for the text in it. */
const under = ({ target }: { target: EventTarget }): Element => present(elementOf(target), 'element under the pointer');

const cardUnder = (event: { target: EventTarget }): string | undefined => under(event).closest<HTMLElement>('[data-card]')?.dataset.card;

/** What a click, two clicks, a key and a right click on a card do: the cards do not hear them one by one. */
function useCardActions({ nodeOf }: Shown) {
  const choose = useCallback(
    (id: string | null) => {
      setMapPlace({ chosen: id });
      const node = id ? nodeOf(id) : undefined;
      if (node) followBeside(node);
    },
    [nodeOf],
  );
  const onClick = (event: MouseEvent): void => {
    // The first of two clicks may have moved the map under the pointer: the second is on the same card all the same.
    const isSecond = event.detail > 1;
    const node = nodeOf((isSecond ? mapPlace.get().chosen : cardUnder(event)) ?? '');
    if (node && isSecond) openBeside(node);
    else choose(node?.id ?? null);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const id = cardUnder(event);
    if (!id || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    choose(id);
  };
  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    showMenuAt(under(event), { x: event.clientX, y: event.clientY }, nodeOf);
  };
  return { choose, handlers: { onClick, onKeyDown, onContextMenu } };
}

/** Why the map is empty. */
function Nothing({ hasSessions }: Readonly<{ hasSessions: boolean }>): ReactElement {
  return <p className="smap-nothing">{hasSessions ? 'Nothing like this. Change the filters, or show the sessions with no links.' : 'There are no sessions yet.'}</p>;
}

export function SessionMap({ isOwn }: Readonly<{ isOwn: boolean }>): ReactElement {
  const { mode, filters, chosen, isBeside } = useValue(mapPlace);
  const { roots, isFailed } = useSessionMap();
  const map = useRef<HTMLDivElement>(null);
  const shown = useShown(roots, filters, chosen);
  const { choose, handlers } = useCardActions(shown);
  useMapKeys(map, isOwn);
  useEffect(() => map.current?.focus({ preventScroll: true }), []);
  const { seen, layout, lit } = shown;
  const change = (next: Filters): void => setMapPlace({ filters: next, chosen: null });
  return (
    <div className="smap" ref={map} tabIndex={-1} role="region" aria-label="Session map">
      <header className="smap-head">
        <h2>Session map</h2>
        <MapFilters roots={roots} filters={filters} onChange={change} error={seen.error} />
        <MapTools isOwn={isOwn} isBeside={isBeside} mode={mode} map={map} shown={shown} />
      </header>
      <div className="smap-body">
        {/* The cards in it are the buttons: it only hears them. */}
        <div className="smap-main" {...handlers}>
          {seen.roots.length === 0 ? <Nothing hasSessions={roots.length > 0} /> : null}
          {seen.roots.length > 0 && mode === 'map' ? <MapCanvas layout={layout} lit={lit} fitKey={JSON.stringify(filters)} /> : null}
          {seen.roots.length > 0 && mode === 'tree' ? <MapTree roots={seen.roots} lit={lit} /> : null}
        </div>
        {shown.chosen ? <MapDetails {...shown.chosen} isBeside={isBeside} onChoose={choose} /> : null}
      </div>
      <MapFooter seen={seen} isFailed={isFailed} />
    </div>
  );
}
