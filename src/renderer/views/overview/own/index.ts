// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The components of the widgets that no common shape can draw: those whose view is of kind `own`.
import type { ComponentType } from 'react';
import type { WidgetId } from '../../../../../shared/src/overview/catalog';
import type { WidgetInput } from '../../../../../shared/src/overview/widget';
import type { PProject } from '../../projects/types';
import type { RunAction } from '../bodies/parts';
import { Actions } from './Actions';
import { Added } from './Added';
import { Graph } from './Graph';
import { QuickTodo } from './QuickTodo';
import { Tracks } from './Tracks';

export type OwnProps = Readonly<{
  project: PProject;
  /** The answers of the sources its definition names, which the grid keeps up to date: it asks for none by itself. */
  sources: WidgetInput['sources'];
  now: number;
  /** The height there is for it, in pixels: the lines under the content are already taken off. */
  room: number;
  onAction: RunAction;
}>;

export const OWN: Partial<Record<WidgetId, ComponentType<OwnProps>>> = {
  actions: Actions,
  tracks: Tracks,
  graph: Graph,
  added: Added,
  quicktodo: QuickTodo,
};
