// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Drawing.tsx — elements drawn to be looked at only, as large as what holds them: a diagram or a layout in its card, and
// wherever else such a file is shown. It is the drawing of the export, shown through <img>, so nothing in it can run. It
// takes its colours from its own place: what holds it needs nothing.
import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { boardSvg } from '../../../../../shared/src/workboard/export-svg';
import type { NewElement } from '../../../../../shared/src/workboard/types';
import { ZoomableImage } from '../../../ui/ZoomableImage';
import { readPaint } from '../board/engine/paint';

const NOBODY = { by: { session: null, name: '' }, ver: 1, placed: 1, written: 1 };
const NONE: Readonly<Record<string, string>> = {};

interface Props {
  elements: readonly NewElement[];
  label: string;
  /** The pictures the file holds, by their path. */
  pictures?: Readonly<Record<string, string>> | undefined;
  /** In a viewer: at its own size when there is room, and made larger with the wheel. */
  isWhole?: boolean;
}

export function Drawing({ elements, label, pictures = NONE, isWhole = false }: Readonly<Props>): ReactElement {
  const node = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState('');
  useLayoutEffect(() => {
    if (!node.current) return;
    const drawn = elements.map((element) => ({ ...element, ...NOBODY }));
    const { svg } = boardSvg(drawn, drawn, { colors: readPaint(node.current), pictures: new Map(Object.entries(pictures)), isBare: true });
    setSource(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  }, [elements, pictures]);
  const picture = isWhole ? <ZoomableImage src={source} alt={label} /> : <img src={source} alt={label} draggable={false} />;
  return (
    <div ref={node} className={`wb-colors wb-drawing${isWhole ? ' wb-drawing-whole' : ''}`}>
      {source ? picture : null}
    </div>
  );
}
