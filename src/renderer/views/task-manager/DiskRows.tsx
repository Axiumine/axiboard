// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Task Manager's disk legend under a ring slice: what they are
// is in shared/src/disk-tree.ts, which the phone uses too.
import * as React from 'react';
import { diskSliceRows } from '../../../../shared/src/disk-tree';
import { CHEVRON } from './chevron';
import type { DiskRow } from '../../../../shared/src/disk-tree';
import type { Slice } from '../../../../shared/src/usage-chart';
import type { Snapshot } from './controller';
import type { ProcessUsage } from './types';

type Format = (bytes: number) => string;

const INDENT = 22;
const INDENT_STEP = 14;

function sizeText(bytes: number | null | undefined, format: Format): string {
  if (bytes === undefined) return '';
  return bytes === null ? '—' : format(bytes);
}

/** A row that opens something has a chevron and opens on a click. */
function LegendRow({ row, format }: Readonly<{ row: DiskRow; format: Format }>): React.ReactElement {
  const { name, bytes, note, title, depth, opens, open } = row;
  const attrs = opens ? { 'data-expand': opens, 'aria-expanded': open, tabIndex: 0 } : {};
  const style = depth ? { paddingLeft: INDENT + depth * INDENT_STEP } : undefined;
  return (
    <li className={`pm-legend-sub${opens ? ' pm-legend-dir' : ''}`} title={title || undefined} style={style} {...attrs}>
      <span></span>
      <span className="pm-legend-name">
        {opens ? <span className={`pm-legend-chevron${open ? ' open' : ''}`} dangerouslySetInnerHTML={{ __html: CHEVRON }}></span> : null}
        {!opens && depth ? <span className="pm-legend-chevron pm-legend-chevron-none"></span> : null}
        {name}
        {note ? <span className="pm-legend-note">{note}</span> : null}
      </span>
      <span className="pm-legend-value">{sizeText(bytes, format)}</span>
      <span></span>
    </li>
  );
}

/** The rows under a ring slice, or null when it has none. */
export function diskDetails(data: ProcessUsage, snap: Snapshot, format: Format) {
  const view = { open: snap.openLegend, dirs: snap.diskDirs, mount: data.disks?.[0]?.mount ?? null };
  return (slice: Pick<Slice, 'kind' | 'project' | 'projects'>): React.ReactElement[] | null => diskSliceRows(slice, view)?.map((row) => <LegendRow key={row.key} row={row} format={format} />) ?? null;
}
