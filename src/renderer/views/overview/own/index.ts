// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The components of the widgets that no common shape can draw: those whose view is of kind `own`.
import type { ComponentType } from 'react';
import type { WidgetId } from '../../../../../shared/src/overview/catalog';
import type { PProject } from '../../projects/types';
import type { RunAction } from '../bodies/parts';

export type OwnProps = Readonly<{
  project: PProject;
  /** Its height in rows (fit.ts has the room there is in it). */
  h: number;
  onAction: RunAction;
}>;

export const OWN: Partial<Record<WidgetId, ComponentType<OwnProps>>> = {};
