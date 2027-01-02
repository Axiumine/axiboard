// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The table widget on the computer: what there is to choose from, and which table a name is.
import { textOf } from '../../../../shared/src/workboard/widgets/widget';
import { workboard } from '../current';
import { WorkboardError } from '../error';
import type { TableService } from '../tables/service';
import type { MadeWidget, WidgetPart, WidgetPlace } from './part';

const fail = (message: string): never => {
  throw new WorkboardError(message);
};
const tables = (): TableService => workboard.tables ?? fail('Axiboard cannot reach the Workboard now.');

const viewsOf = (service: TableService, projectId: string, tableId: string) => service.read(projectId, tableId, { limit: 0 }).then(({ def }) => def.views);

function make({ project }: WidgetPlace, fields: Readonly<Record<string, unknown>>): MadeWidget {
  const service = tables();
  const id = service.named(project.id, textOf(fields, 'table') || fail('Say which "table".'));
  const { tables: own, sources } = service.list(project.id);
  const name = [...own, ...sources].find((one) => one.id === id)?.name ?? 'Table';
  const view = textOf(fields, 'view');
  return { data: { table: id, name, ...(view && { view }) } };
}

export const tablePart: WidgetPart = {
  make,
  async list({ project }, query) {
    const service = tables();
    const { tables: own, sources } = service.list(project.id);
    const wanted = query.toLowerCase();
    const found = [...own, ...sources].filter(({ name }) => name.toLowerCase().includes(wanted));
    return Promise.all(found.map(async ({ id, name }) => ({ label: name, hint: (await viewsOf(service, project.id, id)).map((view) => view.name).join(', '), data: { table: id, name } })));
  },
};
