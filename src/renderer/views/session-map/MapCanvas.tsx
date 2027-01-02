// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map as a map: the cards where the layout puts them, with the arrows between them.
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties, MouseEvent, ReactElement } from 'react';
import { curveOf } from '../../../../shared/src/session-map/export-svg';
import { CARD_WIDTH, ORIGIN_HEIGHT, ORIGIN_WIDTH } from '../../../../shared/src/session-map/layout';
import type { MapLayout, PlacedCard, PlacedLine, PlacedOrigin, PlacedProject } from '../../../../shared/src/session-map/layout';
import type { SeenNode } from '../../../../shared/src/session-map/filters';
import { counted, originName, originSentence } from '../../../../shared/src/session-map/words';
import { Icon } from '../../ui/Icon';
import { ICONS, PICONS } from '../../ui/icons';
import { MapCard, ProjectName } from './MapCard';
import { MiniMap } from './MiniMap';
import { inSight } from './map-view';
import { useMapView } from './use-map-view';
import type { MapMoves } from './use-map-view';

/** What is lit: with a card chosen its chain, else what the filters leave. */
export interface Lit {
  chain: ReadonlySet<string>;
  chosen: string | null;
}

export const isFaint = ({ node, isDimmed }: SeenNode, { chain }: Lit): boolean => (chain.size > 0 ? !chain.has(node.id) : isDimmed);

const LINES = { session: 'started', question: 'asked', thing: 'made' } as const;

function lineClass({ from, to }: PlacedLine, lit: Lit): string {
  const faint = isFaint(to.seen, lit) || (from !== null && isFaint(from.seen, lit));
  const isWorking = to.seen.node.kind === 'session' && to.seen.node.owner.state === 'working';
  return ['smap-line-drawn', `is-${LINES[to.seen.node.kind]}`, faint ? 'is-faint' : lit.chain.size > 0 && 'is-lit', isWorking && 'is-working'].filter(Boolean).join(' ');
}

/** The arrows are under the cards, which do not hear the pointer through them. */
function Arrows({ lines, lit, width, height }: Readonly<{ lines: readonly PlacedLine[]; lit: Lit; width: number; height: number }>): ReactElement {
  return (
    <svg className="smap-arrows" width={width} height={height} aria-hidden="true">
      <defs>
        {Object.values(LINES).map((kind) => (
          <marker key={kind} id={`smap-tip-${kind}`} className={`smap-tip is-${kind}`} viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0.5 0.5 7 4 0.5 7.5z" />
          </marker>
        ))}
      </defs>
      {lines.map((line) => (
        <path key={line.to.seen.node.id} className={lineClass(line, lit)} d={curveOf(line)} markerEnd={`url(#smap-tip-${LINES[line.to.seen.node.kind]})`} />
      ))}
    </svg>
  );
}

const ORIGIN_ICONS: Readonly<Record<PlacedOrigin['owner']['origin']['kind'], string>> = { user: PICONS.terminal(13), phone: PICONS.terminal(13), voice: ICONS.mic(13), terminal: PICONS.terminal(13), schedule: PICONS.clock(13), app: PICONS.globe(13) };

function Origin({ origin: { root, owner, y }, lit }: Readonly<{ origin: PlacedOrigin; lit: Lit }>): ReactElement {
  const icon = root.isLost ? PICONS.x(13) : ORIGIN_ICONS[owner.origin.kind];
  return (
    <div className={`smap-origin${root.isLost ? ' is-lost' : ''}${isFaint(root.seen, lit) ? ' is-faint' : ''}`} style={{ top: y, width: ORIGIN_WIDTH, height: ORIGIN_HEIGHT }} title={originSentence(root)}>
      <Icon svg={icon} />
      <span className="smap-cut">{originName(root)}</span>
    </div>
  );
}

const placeOf = ({ x, y, height }: PlacedCard): CSSProperties => ({ left: x, top: y, width: CARD_WIDTH, height });

function ProjectTitle({ placed: { project, y, sessions, isDimmed } }: Readonly<{ placed: PlacedProject }>): ReactElement {
  return (
    <div className={`smap-heading${isDimmed ? ' is-faint' : ''}`} style={{ top: y }}>
      <ProjectName project={project} size={24} />
      <span className="smap-count">{counted(sessions, 'session')}</span>
    </div>
  );
}

function ZoomButtons({ moves: { view, zoomBy, full, fit } }: Readonly<{ moves: MapMoves }>): ReactElement {
  return (
    <div className="smap-zoom" role="group" aria-label="Zoom">
      <button type="button" title="Smaller" aria-label="Smaller" onClick={() => zoomBy(-1)}>
        −
      </button>
      <button type="button" className="smap-percent" title="Full size" onClick={full}>
        {Math.round(view.zoom * 100)}%
      </button>
      <button type="button" title="Larger" aria-label="Larger" onClick={() => zoomBy(1)}>
        +
      </button>
      <button type="button" onClick={fit}>
        Fit
      </button>
    </div>
  );
}

export interface MapCanvasProps {
  layout: MapLayout;
  lit: Lit;
  /** The map is fitted in the window again when it changes. */
  fitKey: string;
}

/** The key of a click in a map that was dragged: it is the end of the drag. */
const stopAfterDrag =
  (wasDragged: () => boolean) =>
  (event: MouseEvent): void => {
    if (wasDragged()) event.stopPropagation();
  };

export function MapCanvas({ layout, lit, fitKey }: Readonly<MapCanvasProps>): ReactElement {
  const canvas = useRef<HTMLDivElement>(null);
  const moves = useMapView(canvas, layout, fitKey);
  const { view, size, bringIn } = moves;
  const { chosen } = lit;
  // Also when the details, or the page beside, take room from the map.
  useLayoutEffect(() => {
    if (chosen && size.width > 0) bringIn(chosen);
  }, [chosen, size, bringIn]);
  const seen = useMemo(() => inSight(layout, view, size), [layout, view, size]);
  return (
    <div className="smap-canvas" ref={canvas} onPointerDown={moves.onPointerDown} onClickCapture={stopAfterDrag(moves.wasDragged)}>
      <div className="smap-sheet" style={{ width: layout.width, height: layout.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
        <Arrows lines={seen.lines} lit={lit} width={layout.width} height={layout.height} />
        {layout.projects.map((placed) => (
          <ProjectTitle key={placed.project.id ?? ''} placed={placed} />
        ))}
        {layout.origins.map((origin) => (
          <Origin key={origin.owner.id} origin={origin} lit={lit} />
        ))}
        {seen.cards.map((card) => (
          <MapCard key={card.seen.node.id} seen={card.seen} isFaint={isFaint(card.seen, lit)} isChosen={card.seen.node.id === lit.chosen} style={placeOf(card)} />
        ))}
      </div>
      <MiniMap layout={layout} moves={moves} />
      <ZoomButtons moves={moves} />
    </div>
  );
}
