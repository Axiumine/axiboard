// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An image opened full (the file viewer's preview, the chat's viewer, the
// transcript's screenshot) that Ctrl + the wheel makes larger and smaller, Cmd +
// wheel too on a Mac, and a touchpad's pinch. At its smallest the stylesheet lays
// it out to fit; larger, the box around it scrolls, and what is under the pointer
// stays there. A larger one is dragged with the mouse to move around it.
import { useEffect, useRef } from 'react';
import type { ImgHTMLAttributes, ReactElement } from 'react';
import { present } from '../../common/present';
import { followPointer } from './follow-pointer';
import { isMac } from '../terminal/platform';
import { createZoomWheelListener } from '../terminal/terminal-zoom';

const FACTOR = 1.25;
const MOST = 10;
/** A press that moves no farther than this is still a click. */
const SLOP = 3;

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
  image.style.cursor = scale > 1 ? 'grab' : '';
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

/** A drag of a zoomed image scrolls its box; returns what takes it away. */
function wirePan(image: HTMLImageElement): () => void {
  const box = present(image.parentElement, 'box of the image');
  let isDragged = false;
  let stop: (() => void) | null = null;
  // Zoomed is when zoomTo gave it a width.
  const onPress = (event: PointerEvent): void => {
    isDragged = false;
    if (event.button !== 0 || !image.style.width) return;
    // Or the browser selects text instead.
    event.preventDefault();
    const left = box.scrollLeft;
    const top = box.scrollTop;
    image.style.cursor = 'grabbing';
    stop = followPointer(image, event, {
      onMove: (dx, dy) => {
        isDragged ||= Math.hypot(dx, dy) > SLOP;
        box.scrollLeft = left - dx;
        box.scrollTop = top - dy;
      },
      onEnd: () => {
        image.style.cursor = image.style.width ? 'grab' : '';
      },
    });
  };
  // Or the browser drags a ghost of the picture and takes the pointer away.
  const onDragStart = (event: Event): void => {
    if (image.style.width) event.preventDefault();
  };
  // The click that ends a drag is not one that closes what shows the image.
  const onClick = (event: Event): void => {
    if (isDragged) event.stopPropagation();
  };
  image.addEventListener('pointerdown', onPress);
  image.addEventListener('dragstart', onDragStart);
  image.addEventListener('click', onClick);
  return () => {
    stop?.();
    image.removeEventListener('pointerdown', onPress);
    image.removeEventListener('dragstart', onDragStart);
    image.removeEventListener('click', onClick);
  };
}

/** An `<img>` with the zoom. Its parent is the box that scrolls; give it a `key` per picture, so each starts to fit. */
export function ZoomableImage(props: Readonly<ImgHTMLAttributes<HTMLImageElement>>): ReactElement {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const element = present(image.current, 'image');
    const unwireZoom = wireZoom(element);
    const unwirePan = wirePan(element);
    return () => {
      unwireZoom();
      unwirePan();
    };
  }, []);
  return <img ref={image} {...props} />;
}
