// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The parts of Electron that src/main/screen/system-eyes.ts looks with: displays
// with a scale, sources to capture, and images whose pixels can be read.

/** @typedef {{ width: number, height: number }} Size */
/** @typedef {{ x: number, y: number, width: number, height: number }} Area */
/** @typedef {{ id: number, bounds: Area, scaleFactor: number }} Display */

/**
 * An image of one grey, or of these pixels (four bytes each).
 * @param {Size} size
 * @param {Buffer} [pixels]
 * @param {number} [pngBytes] how heavy it is as a PNG
 */
function fakeImage(size, pixels = Buffer.alloc(size.width * size.height * 4, 0x80), pngBytes = 10) {
  /** @type {unknown[]} */
  const done = [];
  const image = {
    done,
    isEmpty: () => size.width === 0,
    getSize: () => size,
    toBitmap: () => pixels,
    crop: (/** @type {Area} */ area) => {
      done.push(['crop', area]);
      return image;
    },
    resize: (/** @type {object} */ options) => {
      done.push(['resize', options]);
      return image;
    },
    toPNG: () => Buffer.alloc(pngBytes, 1),
    toJPEG: (/** @type {number} */ quality) => {
      done.push(['jpeg', quality]);
      return Buffer.alloc(9, 2);
    },
  };
  return image;
}

/**
 * @param {{ displays?: Display[], sources?: { id: string, display_id?: string, thumbnail: object }[], cursor?: { x: number, y: number } }} [options]
 */
function fakeScreenElectron({ displays = [{ id: 1, bounds: { x: 0, y: 0, width: 1600, height: 1000 }, scaleFactor: 1 }], sources = [], cursor = { x: 5, y: 5 } } = {}) {
  /** @type {object[]} */
  const asked = [];
  const holds = (/** @type {Area} */ { x, y, width, height }, /** @type {{ x: number, y: number }} */ point) => point.x >= x && point.y >= y && point.x < x + width && point.y < y + height;
  const first = /** @type {Display} */ (displays[0]);
  const state = { sources, isBroken: false, windows: /** @type {object[]} */ ([]) };
  const electron = {
    desktopCapturer: {
      getSources: (/** @type {object} */ options) => {
        asked.push(options);
        return state.isBroken ? Promise.reject(new Error('Failed to get sources.')) : Promise.resolve(state.sources);
      },
    },
    // The pixels of a display begin where its points do, times its scale: enough for displays side by side.
    screen: {
      getCursorScreenPoint: () => cursor,
      getDisplayNearestPoint: (/** @type {{ x: number, y: number }} */ point) => displays.find(({ bounds }) => holds(bounds, point)) ?? first,
      getAllDisplays: () => displays,
      screenToDipPoint: (/** @type {{ x: number, y: number }} */ { x, y }) => ({ x: x / first.scaleFactor, y: y / first.scaleFactor }),
      dipToScreenPoint: (/** @type {{ x: number, y: number }} */ { x, y }) => ({ x: x * first.scaleFactor, y: y * first.scaleFactor }),
    },
    nativeImage: { createFromBitmap: (/** @type {Buffer} */ pixels, /** @type {Size} */ size) => fakeImage(size, pixels) },
    BrowserWindow: { getAllWindows: () => state.windows },
  };
  return { electron, state, asked };
}

module.exports = { fakeImage, fakeScreenElectron };
