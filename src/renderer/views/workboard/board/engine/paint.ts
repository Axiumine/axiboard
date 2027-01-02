// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// paint.ts — the colours of the board as the theme draws them now, as values a canvas or a file can take: what the sheet
// holds (var, color-mix) is read through a node that wears it.
import { COLORS } from '../../../../../../shared/src/workboard/colors';

export interface Paint {
  /** The fill of a colour of the board, or of one's own. */
  fill: (color: string) => string;
  /** Its stronger shade, for lines and words. */
  line: (color: string) => string;
  ground: string;
  ink: string;
  faint: string;
  block: string;
  veil: string;
}

export function readPaint(host: Element): Paint {
  const probe = host.ownerDocument.createElement('i');
  host.append(probe);
  const resolve = (value: string): string => {
    probe.style.color = value;
    return getComputedStyle(probe).color;
  };
  const shades = (prefix: string): Map<string, string> => new Map(COLORS.map((name) => [name, resolve(`var(--wb-${prefix}-${name})`)]));
  const fills = shades('fill');
  const lines = shades('line');
  const ground = resolve('var(--wb-ground)');
  const ink = resolve('var(--wb-ink)');
  const paint: Paint = {
    ground,
    ink,
    faint: resolve('var(--wb-faint)'),
    block: resolve('var(--wb-raised)'),
    veil: resolve('var(--wb-veil)'),
    fill: (color) => fills.get(color) ?? { none: 'transparent', ink, paper: ground }[color] ?? color,
    line: (color) => lines.get(color) ?? { none: 'transparent', ink, paper: ground }[color] ?? color,
  };
  probe.remove();
  return paint;
}
