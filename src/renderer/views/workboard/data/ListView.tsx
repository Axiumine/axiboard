// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list: a line for each record, under the headings of its groups; only the lines in sight are drawn.
import { useVirtualizer } from '@tanstack/react-virtual';
import { useRef } from 'react';
import type { ReactElement } from 'react';
import { columnsOf } from '../../../../../shared/src/workboard/data/schema';
import { Card } from './Card';
import type { Open } from './context';
import { Ico } from './icons';
import type { Line } from './rows';

const HEIGHT = 34;

interface Props {
  open: Open;
  lines: readonly Line[];
  onOpen: (id: string) => void;
  onNew: () => void;
}

export function ListView({ open, lines, onOpen, onNew }: Readonly<Props>): ReactElement {
  const scroll = useRef<HTMLDivElement>(null);
  const rows = useVirtualizer({ count: lines.length, getScrollElement: () => scroll.current, estimateSize: () => HEIGHT, overscan: 8 });
  const details = columnsOf(open.state.def.properties, open.view).filter((property) => property.type !== 'title' && property.id !== open.view.group);
  return (
    <div ref={scroll} className="wbd-list">
      <div className="wbd-rows" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map((item) => {
          const line = lines[item.index];
          if (!line) return null;
          return (
            <div key={item.index} className="wbd-line" style={{ transform: `translateY(${item.start}px)` }}>
              {'record' in line ? (
                <Card open={open} record={line.record} details={details} className="wbd-entry" onOpen={onOpen} />
              ) : (
                <h3>
                  {line.group.name} <em>{line.group.records.length}</em>
                </h3>
              )}
            </div>
          );
        })}
      </div>
      {!open.state.readOnly && (
        <button type="button" className="wbd-new" onClick={onNew}>
          <Ico name="plus" size={13} /> New record
        </button>
      )}
    </div>
  );
}
