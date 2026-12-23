// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview: its widgets, where its layout puts them, or in two columns or one where there is no room for the
// grid. It is a React root of its own, which stays while the project's page is drawn again around it: it reads its layout
// (use-layout.ts) and the sources of the widgets on screen (use-sources.ts) by itself.
import { memo, useCallback, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { CATALOG, type WidgetId } from '../../../../shared/src/overview/catalog';
import { viewOf, WIDGETS } from '../../../../shared/src/overview/registry';
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { Placed } from '../../../../shared/src/overview/types';
import type { WidgetInput } from '../../../../shared/src/overview/widget';
import { reportError } from '../../app/report-error';
import { useNow } from '../factory/use-now';
import type { PProject } from '../projects/types';
import type { RunAction } from './bodies/parts';
import { cellsOf, type Cell } from './cells';
import { gridDeps } from './grid-deps';
import { OWN } from './own';
import { useOnScreen, useShape } from './use-area';
import { useLayout } from './use-layout';
import { useSources } from './use-sources';
import { WidgetCard } from './WidgetCard';

const MINUTE = 60_000;
const NO_ITEMS: readonly Placed[] = [];

/** A layout may hold widgets that this version does not know: they keep their place, and are not drawn. */
const isKnown = (id: string): id is WidgetId => Object.hasOwn(CATALOG, id);

const sourcesOfWidget = (id: string): readonly SourceName[] => (isKnown(id) && WIDGETS[id]?.sources) || [];

const told = new Set<string>();

/** A widget that fails, fails at every draw: the log hears of each error once. */
function reportOnce(id: WidgetId, error: unknown): void {
  const key = `${id}: ${String(error)}`;
  if (told.has(key)) return;
  told.add(key);
  reportError('render', error, `the widget ${id} of the Overview`);
}

type WidgetProps = Readonly<{ id: WidgetId; cell: Cell; project: PProject; sources: WidgetInput['sources']; now: number }>;

function WidgetView({ id, cell, project, sources, now }: WidgetProps): ReactElement {
  const def = WIDGETS[id] ?? CATALOG[id];
  const onAction = useCallback<RunAction>((action, from) => gridDeps.runAction(project, action, { ...from, sources: sourcesOfWidget(id) }), [project, id]);
  const Own = OWN[id];
  const own = Own && ((room: number) => <Own project={project} sources={sources} now={now} room={room} onAction={onAction} />);
  return <WidgetCard def={def} view={viewOf(id, { sources, now }, reportOnce)} h={cell.h} grows={cell.grows} style={cell.style} now={now} {...(own && { own })} onAction={onAction} />;
}

/** Drawn again when it moved, its project changed, time went by, or one of its own sources did. */
const Widget = memo(WidgetView, (a, b) =>
  a.cell === b.cell && a.project === b.project && a.now === b.now && sourcesOfWidget(a.id).every(name => a.sources[name] === b.sources[name]));

export function OverviewGrid({ project }: Readonly<{ project: PProject }>): ReactElement {
  const area = useRef<HTMLDivElement>(null);
  const layout = useLayout(project.id);
  const shape = useShape(area);
  const items = layout.state === 'ready' ? layout.answer.layout.items : NO_ITEMS;
  const cells = useMemo(() => cellsOf(items, shape).filter(({ id }) => isKnown(id)), [items, shape]);
  const ids = useMemo(() => cells.map(({ id }) => id), [cells]);
  const onScreen = useOnScreen(area, ids);
  const names = useMemo(() => [...new Set([...onScreen].flatMap(sourcesOfWidget))], [onScreen]);
  const sources = useSources(project.id, names);
  const now = useNow(MINUTE / 2);
  return (
    <div ref={area}>
      {layout.state === 'error' ? (
        <div className="git-empty-state" role="alert">
          <div className="git-empty-title">Could not read the layout of the Overview</div>
          <div>{layout.message}</div>
          <button type="button" className="ws-btn ws-btn--sm" onClick={layout.readAgain}>Try again</button>
        </div>
      ) : null}
      {layout.state === 'ready' && !cells.length ? <div className="git-empty-state"><div className="git-empty-title">This Overview has no widgets</div></div> : null}
      <div className={`ov-w-grid is-${shape}`}>
        {cells.map(cell => (isKnown(cell.id) ? <Widget key={cell.id} id={cell.id} cell={cell} project={project} sources={sources} now={now} /> : null))}
      </div>
    </div>
  );
}
