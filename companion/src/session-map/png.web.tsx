// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A PNG of the map on a computer: the browser draws the SVG on a canvas.
import type { ReactNode } from 'react';

import type { DrawPng } from './export';

/** The longest side of a canvas a browser still makes. */
const MOST = 8192;

const draw: DrawPng = async (svg, { width, height }) => {
  const image = new window.Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const scale = Math.min(2, MOST / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The picture could not be drawn');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').split(',')[1]!;
};

export function usePng(): { png: DrawPng; element: ReactNode } {
  return { png: draw, element: null };
}
