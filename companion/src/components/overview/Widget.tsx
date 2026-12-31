// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { memo } from 'react';

import { useCardScale } from '@/overview/fit';
import type { FittedFrame } from '@/overview/fitted';
import type { Sight } from '@/overview/on-screen';
import type { Project } from '@/projects/model';
import { readOf } from '@axiboard/shared/overview/card';
import type { WidgetId } from '@axiboard/shared/overview/catalog';
import { sourcesOf, viewOf, WIDGETS } from '@axiboard/shared/overview/registry';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import type { RunAction } from './bodies/parts';
import { FieldName } from './bodies/TodoField';
import { OWN } from './own';
import { WidgetCard } from './WidgetCard';

// A widget of a project's Overview, with what it shows now: on the Overview, and in the grid where it is composed.

const told = new Set<string>();

/** A widget that fails, fails at every draw: the log hears of each error once. */
function reportOnce(id: WidgetId, error: unknown): void {
  const key = `${id}: ${String(error)}`;
  if (told.has(key)) return;
  told.add(key);
  console.warn(`The widget ${id} of the Overview failed`, error);
}

/** A strip and columns are drawn to the height of their place, and so is what is still being read. */
function fillsItsPlace(view: ReturnType<typeof viewOf>): boolean {
  if (view.state === 'loading') return true;
  const body = readOf(view).ready?.body;
  return body?.kind === 'strip' || (body?.kind === 'bars' && body.as === 'columns');
}

/** Runs an action of the widget `id`. */
export type RunOf = (id: WidgetId, ...what: Parameters<RunAction>) => Promise<boolean>;

type WidgetProps = {
  id: WidgetId;
  frame: FittedFrame;
  project: Project;
  sources: WidgetInput['sources'];
  now: number;
  sight: Sight;
  /** Whether a part of it is in sight, or close to it. */
  isOnScreen: boolean;
  run: RunOf;
};

function WidgetView({ id, frame, project, sources, now, sight, run }: Omit<WidgetProps, 'isOnScreen'>) {
  const { h, grows, left, top, width, height } = frame;
  const scale = useCardScale();
  const onAction: RunAction = (action, from) => run(id, action, from);
  const Own = OWN[id];
  const view = viewOf(id, { sources, now }, reportOnce);
  // What draws itself to the height it is given keeps its place whole.
  const fits = frame.fits && !Own && !fillsItsPlace(view);
  const place = fits ? { maxHeight: frame.most } : { height: frame.most ?? height };
  return (
    <FieldName value={`${project.id}:${id}`}>
      <WidgetCard
        def={WIDGETS[id]}
        view={view}
        h={h}
        grows={grows}
        width={width}
        style={top === undefined ? null : { position: 'absolute', left, top, ...place }}
        now={now}
        own={Own && ((room, inside) => <Own project={project} sources={sources} now={now} room={room} width={inside} scale={scale} onAction={onAction} />)}
        onHeight={(measured) => sight.measured(id, measured)}
        onAction={onAction}
      />
    </FieldName>
  );
}

/** A fitted frame is made anew at each draw: the same place is the same frame. */
const isSameFrame = (a: FittedFrame, b: FittedFrame): boolean => a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height && a.most === b.most && a.h === b.h && a.grows === b.grows;

/** Drawn again when it moved, its project changed, one of its own sources did, or time went by: out of sight it keeps the time it was drawn at, until it comes back. */
export const Widget = memo<WidgetProps>(WidgetView, (a, b) => isSameFrame(a.frame, b.frame) && a.project === b.project && (a.now === b.now || !b.isOnScreen) && a.sight === b.sight && sourcesOf(a.id).every((name) => a.sources[name] === b.sources[name]));
