// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// An X server that is made up, behind the few functions of koffi and Xlib that
// src/main/screen/x11-windows.ts calls. A property is a list of numbers, a text or its bytes.

const assert = require('node:assert/strict');

/** @typedef {{ x: number, y: number, width: number, height: number }} Area */
/** `goes`: it closes after its size was read. `inside`: the window it is in, when that is not the whole screen; one with a higher number is over the others. */
/** @typedef {{ properties: Record<string, number[] | string | Buffer | null>, area?: Area, goes?: boolean, inside?: number, isHidden?: boolean }} FakeWindow */
/** @typedef {number | bigint} Id */
/**
 * What the caller has room for, filled in.
 * @typedef {number[]} Out
 */
/** @typedef {[display: string, id: Id, atom: Id, from: number, length: number, remove: number, wanted: Id, type: Out, format: Out, count: Out, left: Out, data: { bytes: number[] | Buffer }[]]} PropertyArgs */
/** @typedef {[display: string, id: Id, root: Out, x: Out, y: Out, width: Out, height: Out]} GeometryArgs */
/** @typedef {[display: string, id: Id, root: Out, parent: Out, children: unknown[], count: Out]} TreeArgs */
/** @typedef {[display: string, id: Id, to: Id, fromX: number, fromY: number, x: Out, y: Out, child: Out]} PlaceArgs */

const ROOT = 1;
const SCREEN = { x: 0, y: 0, width: 1600, height: 1000 };

/**
 * @param {Area} area
 * @param {number} x
 * @param {number} y
 */
const holds = (area, x, y) => x >= area.x && y >= area.y && x < area.x + area.width && y < area.y + area.height;

/**
 * @param {{ windows: Record<number, FakeWindow>, root: Record<string, number[] | string | Buffer>, hasDisplay?: boolean, focus?: number }} server `focus`: the window that has it, when that is not the active one.
 * @param {Record<string, Function>} [more] Other functions of its libraries.
 */
function fakeX11(server, more = {}) {
  /** @type {string[]} */
  const atoms = [''];
  /** @param {string} name */
  const atomOf = (name) => (atoms.includes(name) ? atoms.indexOf(name) : atoms.push(name) - 1);
  const calls = { opened: 0, freed: 0, handlers: /** @type {(() => number)[]} */ ([]) };
  /** @param {number} id */
  const propertiesOf = (id) => (id === ROOT ? server.root : server.windows[id]?.properties);
  /** @param {number | bigint} id */
  const areaOf = (id) => (Number(id) === ROOT ? SCREEN : server.windows[Number(id)]?.area);

  /** @type {Record<string, Function>} */
  const xlib = {
    XOpenDisplay: () => {
      calls.opened += 1;
      return server.hasDisplay === false ? null : 'display';
    },
    XDefaultRootWindow: () => ROOT,
    XInternAtom: (/** @type {string} */ _display, /** @type {string} */ name) => atomOf(name),
    XSetErrorHandler: (/** @type {() => number} */ handler) => {
      calls.handlers.push(handler);
      return null;
    },
    XFree: () => {
      calls.freed += 1;
      return 1;
    },
    XGetWindowProperty: (/** @type {PropertyArgs} */ ...[, id, atom, , , , , type, format, count, , data]) => {
      const properties = propertiesOf(Number(id));
      // As the server does for a window that is gone.
      if (!properties) return 3;
      const value = properties[atoms[Number(atom)] ?? ''];
      if (value === undefined) return 0;
      type[0] = 4;
      // The server ran out of memory for the answer.
      if (value === null) return 0;
      const bytes = typeof value === 'string' ? Buffer.from(value) : value;
      format[0] = Buffer.isBuffer(bytes) ? 8 : 32;
      count[0] = bytes.length;
      data[0] = { bytes };
      return 0;
    },
    XGetInputFocus: (/** @type {string} */ _display, /** @type {Out} */ focused) => {
      focused[0] = server.focus ?? Number(server.root._NET_ACTIVE_WINDOW?.[0] ?? 0);
      return 1;
    },
    XQueryTree: (/** @type {TreeArgs} */ ...[, id, , parent, children, count]) => {
      const window = server.windows[Number(id)];
      parent[0] = window?.inside ?? ROOT;
      if (Number(id) === ROOT) {
        const inside = Object.entries(server.windows).flatMap(([each, { inside: within = ROOT }]) => (within === ROOT ? [Number(each)] : []));
        count[0] = inside.length;
        children[0] = inside.length ? { bytes: inside } : null;
        return 1;
      }
      children[0] = window?.inside ? { bytes: [] } : null;
      return window ? 1 : 0;
    },
    XGetWindowAttributes: (/** @type {string} */ _display, /** @type {Id} */ id, /** @type {Uint8Array} */ told) => {
      const window = server.windows[Number(id)];
      if (window) new DataView(told.buffer).setInt32(92, window.isHidden ? 0 : 2, true);
      return window ? 1 : 0;
    },
    XGetGeometry: (/** @type {GeometryArgs} */ ...[, id, , , , width, height]) => {
      const area = areaOf(id);
      if (!area) return 0;
      width[0] = area.width;
      height[0] = area.height;
      return 1;
    },
    XTranslateCoordinates: (/** @type {PlaceArgs} */ ...[, id, to, fromX, fromY, x, y, child]) => {
      if (id === ROOT) {
        if (server.windows[Number(to)]?.goes) return 0;
        const over = Object.entries(server.windows).filter(([, { inside = ROOT, area }]) => inside === Number(to) && area && holds(area, fromX, fromY));
        child[0] = Number(over.at(-1)?.[0] ?? 0);
        return 1;
      }
      const area = areaOf(id);
      if (!area || server.windows[Number(id)]?.goes) return 0;
      x[0] = area.x;
      y[0] = area.y;
      return 1;
    },
  };
  /** @type {Set<string>} */
  const named = new Set();
  const koffi = {
    load: () => ({ func: (/** @type {string} */ name) => more[name] ?? xlib[name] }),
    out: (/** @type {unknown} */ type) => type,
    inout: (/** @type {unknown} */ type) => type,
    struct: (/** @type {string} */ name) => name,
    pointer: (/** @type {unknown} */ type) => type,
    // As koffi does: a name is for one type, for as long as the process lasts.
    proto: (/** @type {string} */ definition, /** @type {string[] | undefined} */ args) => {
      assert.ok(args !== undefined || !named.has(definition), 'Duplicate type name');
      if (!args) named.add(definition);
      return 'handler';
    },
    register: (/** @type {unknown} */ handler) => handler,
    decode: (/** @type {{ bytes: number[] | Buffer }} */ { bytes }) => (Buffer.isBuffer(bytes) ? new Uint8Array(bytes) : BigUint64Array.from(bytes, BigInt)),
  };
  /** The numbers of these atoms, for a property that lists them. @param {string[]} names */
  const atomsOf = (...names) => names.map(atomOf);
  return { koffi, calls, atomsOf };
}

module.exports = { fakeX11 };
