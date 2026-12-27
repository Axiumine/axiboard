// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Lines: a text, cut after its last whole line that fits.
import type { ReactElement } from 'react';

const LINE = 20;

export function Lines({ lines, height }: Readonly<{ lines: readonly { text: string; strong?: boolean }[]; height: number }>): ReactElement {
  return (
    <div className="ov-w-lines" style={{ WebkitLineClamp: Math.max(1, Math.floor(height / LINE)) }}>
      {/* The lines of a text have no name of their own, and may repeat. */}
      {lines.map(({ text, strong }, index) => (
        <p key={index} className={strong ? 'is-strong' : undefined}>
          {text}
        </p>
      ))}
    </div>
  );
}
