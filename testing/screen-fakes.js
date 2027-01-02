// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A screen for the tests of src/main/screen: windows and pictures that are
// made up, and eyes that see them and write down what they were asked.

/** @typedef {import('../src/main/screen/eyes').SeenWindow} SeenWindow */
/** @typedef {import('../src/main/screen/eyes').Eyes} Eyes */
/** @typedef {import('../src/main/screen/eyes').Picture} Picture */

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * A window of an app; what is not said is that of a browser in a corner of the screen.
 * @param {Partial<SeenWindow>} [of]
 * @returns {SeenWindow}
 */
const windowOf = (of = {}) => ({ id: '7', app: 'Firefox', title: 'News', area: { x: 100, y: 50, width: 800, height: 600 }, isOurs: false, ...of });

/**
 * A picture with these bytes for each part of it, whether it is sent or compared.
 * @param {import('../src/main/screen/coordinates').Size} size
 * @param {Picture['encode']} encode
 * @returns {Picture}
 */
const pictureWith = (size, encode) => ({ size, encode, pixels: (part) => encode(part, { width: part.width, height: part.height }) });

/**
 * A picture that says what was asked of it in the bytes it gives.
 * @param {number} width
 * @param {number} height
 * @returns {Picture}
 */
const pictureOf = (width, height) => pictureWith({ width, height }, (part, size) => Buffer.concat([PNG, Buffer.from(JSON.stringify({ part, size }))]));

/** What pictureOf was asked for, out of the bytes. @param {Buffer} bytes */
const askedOf = (bytes) => /** @type {{ part: object, size: object }} */ (JSON.parse(bytes.subarray(PNG.length).toString()));

/**
 * Eyes over these windows, from the front to the back. `screen` can be changed while they look.
 * @param {{ sees?: Eyes['sees'], windows?: SeenWindow[] }} [options]
 */
function fakeEyes({ sees = 'windows', windows = [windowOf()] } = {}) {
  const screen = { windows, picture: /** @type {Picture | null} */ (pictureOf(1600, 1200)), display: { x: 0, y: 0, width: 1920, height: 1080 }, code: /** @type {string | null} */ (null) };
  /** The codes they were opened with. @type {(string | null)[]} */
  const codes = [];
  /** Whether they were asked for a code, or opened, for hands that act. @type {(boolean | undefined)[]} */
  const acts = [];
  /** @type {string[]} */
  const looked = [];
  /** What the eyes were told the user let. @type {import('../src/main/screen/eyes').Wanted[]} */
  const opened = [];
  /** @type {Eyes} */
  const eyes = {
    sees,
    unlockCode: (_wanted, isToAct) => {
      acts.push(isToAct);
      return screen.code;
    },
    open: (wanted, code, isToAct) => {
      opened.push(wanted);
      codes.push(code);
      acts.push(isToAct);
      return Promise.resolve();
    },
    close: () => {
      opened.length = 0;
    },
    lock: () => {},
    windows: () => Promise.resolve(screen.windows),
    windowAt: () => Promise.resolve(screen.windows[0] ?? null),
    lookAt: ({ id }) => {
      looked.push(id);
      return Promise.resolve(screen.picture);
    },
    lookAtDisplay: () => {
      looked.push('display');
      return Promise.resolve(screen.picture && { picture: screen.picture, area: screen.display });
    },
    lookAtPicked: () => {
      looked.push('picked');
      return Promise.resolve(screen.picture);
    },
  };
  return { eyes, screen, looked, opened, codes, acts };
}

module.exports = { askedOf, fakeEyes, pictureOf, pictureWith, windowOf };
