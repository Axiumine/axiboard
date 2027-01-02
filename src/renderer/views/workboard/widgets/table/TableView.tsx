// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// TableView.tsx — a table on the board: its first records, in the view chosen on the card. It is written in where it is in
// full, in the tables of the Workboard.
import type { ReactElement } from 'react';
import { textOf, type WidgetData } from '../../../../../../shared/src/workboard/widgets/widget';
import { TableCard } from '../../data/TableCard';
import type { PartTarget } from '../../host';
import type { WidgetViewProps } from '../view';

export const tableOf = (data: WidgetData): PartTarget => ({ part: 'tables', id: textOf(data, 'table') });

export function TableView({ data, host, projectId, open, keep }: Readonly<WidgetViewProps>): ReactElement {
  return <TableCard host={host.tables} projectId={projectId} data={{ table: tableOf(data).id, view: textOf(data, 'view') }} onOpen={open} onView={(view) => keep({ ...data, view })} />;
}
