// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list's tree and its rows call of the modules that draw them: those import the tree, so they are given here by
// app/wire/projects.ts.
import { seam } from '../../state/seam';
import type * as Drawers from './drawers-render';
import type * as List from './list-render';
import type * as Rows from './list-rows';
import type * as Menus from './menus-items';
import type * as Order from './order-drag';

export interface ListActions {
  drawers: typeof Drawers;
  list: typeof List;
  rows: typeof Rows;
  menus: typeof Menus;
  order: typeof Order;
}

export const [listActions, setListActions] = seam<ListActions>('the actions of the project list');
