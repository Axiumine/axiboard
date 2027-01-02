// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What every part of an open table has: its model and state, the view shown, and how to say something.
import type { Property, View } from '../../../../../shared/src/workboard/data/model';
import type { TablesHost } from './host';
import type { TableModel, TableState } from './table-model';

export interface Open {
  host: TablesHost;
  model: TableModel;
  state: TableState;
  view: View;
  title: Property;
  /** Changes the view shown: kept with a table of the user, held while open for a source. */
  setView: (change: Partial<View>) => void;
  /** Shows what could not be done. */
  warn: (message: string) => void;
}

/** Makes the changes, and says why when they could not be made. */
export function make({ model, warn }: Pick<Open, 'model' | 'warn'>, ...change: Parameters<TableModel['change']>): void {
  void model.change(...change).then((error) => {
    if (error) warn(error);
  });
}

/** Whether the properties and views of the table can be changed: a source's are as Axiboard made them. */
export const isOwn = ({ model }: Pick<Open, 'model'>): boolean => !model.id.startsWith('axiboard:');
