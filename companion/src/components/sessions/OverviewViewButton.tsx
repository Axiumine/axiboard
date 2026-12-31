// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';

import { HeaderButton } from '@/components/HeaderButton';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { loadPrefs } from '@/store/prefs';
import { COLUMN_CHOICES, ROW_CHOICES, parseOverviewView, useOverviewView } from '@/sessions/overview-view';

/** The View menu: columns, rows, grid or carousels, with the one in use marked. */
export function OverviewViewButton() {
  const [open, setOpen] = useState(false);
  const chosen = useOverviewView((s) => s.view);
  const change = useOverviewView((s) => s.change);
  const view = chosen ?? parseOverviewView(loadPrefs().overviewView);
  const option = (label: string, on: boolean, onPress: () => void): SheetOption => ({ label, hint: on ? 'in use' : undefined, onPress });
  const options = [
    ...COLUMN_CHOICES.map((columns) => option(columns ? `Columns: ${columns}` : 'Columns: Auto', view.columns === columns, () => change({ columns }))),
    ...ROW_CHOICES.map((rows) => option(rows ? `Rows on a page: ${rows}` : 'Rows on a page: Auto', view.rows === rows, () => change({ rows }))),
    option('Groups as sections', !view.carousels, () => change({ carousels: false })),
    option('Groups as carousels', view.carousels, () => change({ carousels: true })),
  ];
  return (
    <>
      <HeaderButton icon="grid-outline" label="View" accessibilityLabel="View" onPress={() => setOpen(true)} />
      <Sheet visible={open} title="View" options={options} onClose={() => setOpen(false)} />
    </>
  );
}
