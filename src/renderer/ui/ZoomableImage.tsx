// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An image opened full (the file viewer's preview, the chat's viewer, the
// transcript's screenshot) that Ctrl + the wheel makes larger and smaller, Cmd +
// wheel too on a Mac, and a touchpad's pinch. At its smallest the stylesheet lays
// it out to fit; larger, the box around it scrolls, and what is under the pointer
// stays there.
import { useEffect, useRef } from 'react';
import type { ImgHTMLAttributes, ReactElement } from 'react';
import { present } from '../../common/present';
import { isMac } from '../terminal/platform';
import { createZoomWheelListener } from '../terminal/terminal-zoom';

const FACTOR = 1.25;
const MOST = 10;

interface Point {
  x: number;
  y: number;
}

/** Make the image `scale` times the width that fits, and scroll its box so that what is at `at` stays there. */
function zoomTo(image: HTMLImageElement, scale: number, fitted: number, at: Point): void {
  const box = present(image.parentElement, 'box of the image');
  const before = image.getBoundingClientRect();
  const free = scale > 1 ? 'none' : '';
  Object.assign(image.style, { width: scale > 1 ? `${fitted * scale}px` : '', maxWidth: free, maxHeight: free, flex: free });
  // Not laid out: there is nothing to hold in place.
  if (!before.width || !before.height) return;
  const after = image.getBoundingClientRect();
  box.scrollLeft += after.left + ((at.x - before.left) * after.width) / before.width - at.x;
  box.scrollTop += after.top + ((at.y - before.top) * after.height) / before.height - at.y;
}

/** The zoom wheel over the image's box zooms the image; returns what takes it away. */
function wireZoom(image: HTMLImageElement): () => void {
  const box = present(image.parentElement, 'box of the image');
  let scale = 1;
  let fitted = 0;
  let at: Point = { x: 0, y: 0 };
  const zoom = createZoomWheelListener({
    mac: isMac(),
    onStep: (step) => {
      if (scale === 1) fitted = image.clientWidth;
      const next = Math.min(MOST, Math.max(1, scale * FACTOR ** step));
      // No width yet: the image has not loaded.
      if (!fitted || next === scale) return;
      scale = next;
      zoomTo(image, scale, fitted, at);
    },
  });
  const onWheel = (event: WheelEvent): void => {
    at = { x: event.clientX, y: event.clientY };
    zoom(event);
  };
  box.addEventListener('wheel', onWheel, { capture: true, passive: false });
  return () => box.removeEventListener('wheel', onWheel, { capture: true });
}

/** An `<img>` with the zoom. Its parent is the box that scrolls; give it a `key` per picture, so each starts to fit. */
export function ZoomableImage(props: Readonly<ImgHTMLAttributes<HTMLImageElement>>): ReactElement {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => wireZoom(present(image.current, 'image')), []);
  return <img ref={image} {...props} />;
}
