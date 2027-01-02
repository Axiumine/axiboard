// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The record opened beside a table, and how a new one is made.
import { useState } from 'react';
import { make, type Open } from './context';
import { newId } from './editing';

export function useRecords(open: Open | null) {
  const [openedId, setOpened] = useState<string | null>(null);
  /** The values of a new item of a source, which is asked its name first. */
  const [naming, setNaming] = useState<Record<string, unknown> | null>(null);
  const add = (values: Record<string, unknown>): string | null => {
    if (!open) return null;
    const id = `r${newId()}`;
    make(open, [{ op: 'add', id, values }], 'Added.');
    return id;
  };
  const start = (values: Record<string, unknown> = {}): void => {
    if (open?.model.id.startsWith('axiboard:') === true) setNaming(values);
    else setOpened(add(values));
  };
  const name = (title: string): void => {
    if (open && naming) add({ ...naming, [open.title.id]: title });
  };
  const record = openedId === null ? undefined : open?.state.records.get(openedId);
  return { record, setOpened, naming, setNaming, start, name };
}
