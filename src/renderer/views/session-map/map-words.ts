// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the session map that only this app has, and the colours of its picture.
import { formatBytes } from '../../../../shared/src/actions-model';
import type { MapPalette } from '../../../../shared/src/session-map/export-svg';
import type { MapWords } from '../../../../shared/src/session-map/words';
import { formatDate, harnessLabel } from '../../ui/utils';

export const MAP_WORDS: MapWords = {
  ago: (at) => formatDate(new Date(at)),
  cli: (cli) => (cli === 'terminal' ? 'Terminal' : harnessLabel(cli)),
  bytes: formatBytes,
};

/** A colour of the theme as a picture can have it, which knows no variable. */
export function mapPalette(map: Element): MapPalette {
  const probe = map.ownerDocument.createElement('span');
  map.append(probe);
  const pen = map.ownerDocument.createElement('canvas').getContext('2d');
  const color = (name: string): string => {
    probe.style.color = `var(--smap-${name})`;
    const { color: found } = getComputedStyle(probe);
    if (!pen) return found;
    pen.fillStyle = found;
    return pen.fillStyle;
  };
  const palette: MapPalette = {
    ground: color('ground'),
    card: color('card'),
    border: color('border'),
    text: color('text'),
    dim: color('dim'),
    started: color('started'),
    asked: color('asked'),
    made: color('made'),
    states: { attention: color('attention'), working: color('working'), awaiting: color('awaiting'), ready: color('ready'), idle: color('idle'), stopped: color('stopped') },
  };
  probe.remove();
  return palette;
}
