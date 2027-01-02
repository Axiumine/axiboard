// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lines a view draws: its records, with a heading before each group when it is grouped.
import { groupRecords } from '../../../../../shared/src/workboard/data/group';
import type { Property, TableRecord, View } from '../../../../../shared/src/workboard/data/model';
import type { Group } from '../../../../../shared/src/workboard/data/query';

export type Line = { group: Group } | { record: TableRecord; group?: undefined };

export function linesOf(properties: readonly Property[], view: View, records: readonly TableRecord[]): Line[] {
  const property = properties.find((one) => one.id === view.group);
  if (!property) return records.map((record) => ({ record }));
  return groupRecords(property, records)
    .filter((group) => group.records.length > 0)
    .flatMap((group): Line[] => [{ group }, ...group.records.map((record) => ({ record }))]);
}

export const recordsIn = (lines: readonly Line[]): TableRecord[] => lines.flatMap((line) => ('record' in line ? [line.record] : []));
