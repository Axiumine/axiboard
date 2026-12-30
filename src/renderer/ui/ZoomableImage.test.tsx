// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { ZoomableImage } from './ZoomableImage';
import { instance } from '../../../testing/must';
import { partly } from '../../../testing/stand-in';

afterEach(() => cleanup());

/** An image 200 wide to fit and half as high, laid out as wide as its style says. */
function draw(fitted = 200, laidOut = true) {
  const view = render(
    <div>
      <ZoomableImage src="a.png" alt="a" />
    </div>,
  );
  const box = instance(view.container.firstElementChild, HTMLDivElement);
  const image = instance(box.firstElementChild, HTMLImageElement);
  Object.defineProperty(box, 'scrollLeft', { value: 0, writable: true });
  Object.defineProperty(box, 'scrollTop', { value: 0, writable: true });
  Object.defineProperty(image, 'clientWidth', { value: fitted });
  image.getBoundingClientRect = () => {
    const width = laidOut ? parseFloat(image.style.width) || fitted : 0;
    return partly<DOMRect>({ left: 0, top: 0, width, height: width / 2 });
  };
  return { view, box, image };
}

function wheel(target: Element, deltaY: number, ctrlKey = true): WheelEvent {
  const event = new WheelEvent('wheel', { deltaY, ctrlKey, clientX: 50, clientY: 40, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe('ZoomableImage', () => {
  test('Ctrl + wheel up makes it larger, and keeps what is under the pointer there', () => {
    const { box, image } = draw();
    const event = wheel(box, -120);
    expect(event.defaultPrevented).toBe(true);
    expect(image.style.width).toBe('250px');
    expect(image.style.maxWidth).toBe('none');
    expect(image.style.maxHeight).toBe('none');
    expect(box.scrollLeft).toBe(12.5);
    expect(box.scrollTop).toBe(10);
  });

  test('goes no larger than ten times, and back down to the size that fits, no smaller', () => {
    const { box, image } = draw();
    for (let i = 0; i < 20; i++) wheel(box, -120);
    expect(image.style.width).toBe('2000px');
    for (let i = 0; i < 20; i++) wheel(box, 120);
    expect(image.style.width).toBe('');
    expect(image.style.maxWidth).toBe('');
  });

  test('leaves a wheel without Ctrl to the box', () => {
    const { box, image } = draw();
    expect(wheel(box, -120, false).defaultPrevented).toBe(false);
    expect(image.style.width).toBe('');
  });

  test('does nothing before the image has a width', () => {
    const { box, image } = draw(0);
    wheel(box, -120);
    expect(image.style.width).toBe('');
  });

  test('zooms without scrolling where the image is not laid out', () => {
    const { box, image } = draw(200, false);
    wheel(box, -120);
    expect(image.style.width).toBe('250px');
    expect(box.scrollLeft).toBe(0);
  });

  test('stops listening when it goes', () => {
    const { view, box } = draw();
    view.unmount();
    expect(wheel(box, -120).defaultPrevented).toBe(false);
  });
});
