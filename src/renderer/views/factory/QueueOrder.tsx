// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The order the picked items run in, and the buttons that move one up or down.
import type { ReactElement } from 'react';

export interface QueueOrderProps {
  /** The keys picked, in the order they run. */
  readonly keys: readonly string[];
  readonly titleOf: (key: string) => string;
  readonly onMove: (key: string, delta: -1 | 1) => void;
}

export function QueueOrder({ keys, titleOf, onMove }: Readonly<QueueOrderProps>): ReactElement {
  return (
    <ol className="fx-order" aria-label="Run order">
      {keys.map((key, index) => {
        const title = titleOf(key);
        return (
          <li key={key} className="fx-order-row">
            <span className="fx-order-title">{title}</span>
            <button type="button" className="fx-btn fx-order-btn" aria-label={`Move ${title} up`} disabled={index === 0} onClick={() => onMove(key, -1)}>
              ↑
            </button>
            <button type="button" className="fx-btn fx-order-btn" aria-label={`Move ${title} down`} disabled={index === keys.length - 1} onClick={() => onMove(key, 1)}>
              ↓
            </button>
          </li>
        );
      })}
    </ol>
  );
}
