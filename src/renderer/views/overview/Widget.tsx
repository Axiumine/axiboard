// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A widget of the Overview by its id: its card with what its sources say, in the grid and, where nothing it has acts, in the
// grid that is being composed.
import { memo, useCallback } from 'react';
import type { ReactElement } from 'react';
import { CATALOG, type WidgetId } from '../../../../shared/src/overview/catalog';
import { sourcesOf, viewOf, WIDGETS } from '../../../../shared/src/overview/registry';
import type { WidgetInput } from '../../../../shared/src/overview/widget';
import { reportError } from '../../app/report-error';
import type { PProject } from '../projects/types';
import type { RunAction } from './bodies/parts';
import { FieldName } from './bodies/TodoField';
import type { Cell } from './cells';
import { gridDeps } from './grid-deps';
import { OWN } from './own';
import { WidgetCard } from './WidgetCard';

const told = new Set<string>();

/** A widget that fails, fails at every draw: the log hears of each error once. */
function reportOnce(id: WidgetId, error: unknown): void {
  const key = `${id}: ${String(error)}`;
  if (told.has(key)) return;
  told.add(key);
  reportError('render', error, `the widget ${id} of the Overview`);
}

/** With `isStill` no action runs, whatever is pressed. */
type WidgetProps = Readonly<{ id: WidgetId; cell: Cell; project: PProject; sources: WidgetInput['sources']; now: number; isStill?: boolean }>;

function WidgetView({ id, cell, project, sources, now, isStill = false }: WidgetProps): ReactElement {
  const def = WIDGETS[id] ?? CATALOG[id];
  const onAction = useCallback<RunAction>(
    (action, from) => (isStill ? Promise.resolve(false) : gridDeps.runAction(project, action, { ...from, sources: sourcesOf(id) })),
    [project, id, isStill],
  );
  const Own = OWN[id];
  const own = Own && ((room: number) => <Own project={project} sources={sources} now={now} room={room} onAction={onAction} />);
  return (
    <FieldName value={`${project.id}:${id}`}>
      <WidgetCard def={def} view={viewOf(id, { sources, now }, reportOnce)} h={cell.h} grows={cell.grows} style={cell.style} now={now} {...(own && { own })} onAction={onAction} />
    </FieldName>
  );
}

/** Drawn again when it moved, its project changed, time went by, or one of its own sources did. */
export const Widget = memo(WidgetView, (a, b) =>
  a.cell === b.cell && a.project === b.project && a.now === b.now && a.isStill === b.isStill && sourcesOf(a.id).every(name => a.sources[name] === b.sources[name]));
