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

  const pointer = (target: EventTarget, type: string, init: MouseEventInit = {}): PointerEvent => {
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, buttons: 1, ...init });
    target.dispatchEvent(event);
    return event;
  };

  /** Whether a click on the image gets to what is around it. */
  function clicks(box: HTMLElement, image: HTMLElement): boolean {
    let reached = false;
    const hear = () => (reached = true);
    box.addEventListener('click', hear);
    image.click();
    box.removeEventListener('click', hear);
    return reached;
  }

  const dragStarts = (image: HTMLElement): boolean => image.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));

  test('a drag of a zoomed image scrolls its box, and its click stays on the image', () => {
    const { box, image } = draw();
    wheel(box, -120);
    expect(image.style.cursor).toBe('grab');
    expect(dragStarts(image)).toBe(false);
    expect(pointer(image, 'pointerdown', { clientX: 100, clientY: 100 }).defaultPrevented).toBe(true);
    expect(image.style.cursor).toBe('grabbing');
    pointer(window, 'pointermove', { clientX: 90, clientY: 95 });
    expect(box.scrollLeft).toBe(22.5);
    expect(box.scrollTop).toBe(15);
    pointer(window, 'pointerup');
    expect(image.style.cursor).toBe('grab');
    expect(clicks(box, image)).toBe(false);
  });

  test('a press that does not move is still a click', () => {
    const { box, image } = draw();
    wheel(box, -120);
    pointer(image, 'pointerdown');
    pointer(window, 'pointermove', { clientX: 1 });
    pointer(window, 'pointerup');
    expect(clicks(box, image)).toBe(true);
  });

  test('an image that fits, or another button, drags nothing', () => {
    const { box, image } = draw();
    expect(dragStarts(image)).toBe(true);
    expect(pointer(image, 'pointerdown').defaultPrevented).toBe(false);
    wheel(box, -120);
    expect(pointer(image, 'pointerdown', { button: 2 }).defaultPrevented).toBe(false);
  });

  test('a drag during which the zoom goes back to fit leaves no grab cursor', () => {
    const { box, image } = draw();
    wheel(box, -120);
    pointer(image, 'pointerdown');
    wheel(box, 120);
    pointer(window, 'pointerup');
    expect(image.style.cursor).toBe('');
  });

  test('a drag ends when the image goes', () => {
    const { view, box, image } = draw();
    wheel(box, -120);
    pointer(image, 'pointerdown');
    view.unmount();
    const left = box.scrollLeft;
    pointer(window, 'pointermove', { clientX: 30 });
    expect(box.scrollLeft).toBe(left);
  });

  test('stops listening when it goes', () => {
    const { view, box } = draw();
    view.unmount();
    expect(wheel(box, -120).defaultPrevented).toBe(false);
  });
});
