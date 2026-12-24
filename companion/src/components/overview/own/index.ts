// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ComponentType } from 'react';

import type { CardScale } from '@/overview/fit';
import type { Project } from '@/projects/model';
import type { WidgetId } from '@axiboard/shared/overview/catalog';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import type { RunAction } from '../bodies/parts';
import { Actions } from './Actions';
import { Added } from './Added';
import { Graph } from './Graph';
import { QuickTodo } from './QuickTodo';
import { Tracks } from './Tracks';

// The components of the widgets that no common shape can draw: those whose view is of kind `own`.

export type OwnProps = {
  project: Project;
  /** The answers of the sources its definition names, which the Overview keeps up to date: it asks for none by itself. */
  sources: WidgetInput['sources'];
  now: number;
  /** The height there is for it, in dp: the lines under the content are already taken off. Infinity where it takes all it needs. */
  room: number;
  /** The width of the content. */
  width: number;
  /** The sizes for how big the text is: its heights follow them, and its texts are `CardText`. */
  scale: CardScale;
  onAction: RunAction;
};

export const OWN: Partial<Record<WidgetId, ComponentType<OwnProps>>> = {
  actions: Actions,
  tracks: Tracks,
  graph: Graph,
  added: Added,
  quicktodo: QuickTodo,
};
