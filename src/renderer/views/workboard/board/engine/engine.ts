// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine.ts — the board on the screen: one layer for the world, moved by a transform, and one over it for what is not part of
// it. Panning and zooming write the DOM and nothing else; React draws when what is in sight changes (mounting.ts).
import { around, listed } from '../../../../../../shared/src/workboard/geometry';
import type { BoardElement, Box, Paper, Point } from '../../../../../../shared/src/workboard/types';
import type { BoardDoc } from '../model/doc';
import { Emitter } from '../model/emitter';
import { clampZoom, fitted, seen, toScreen, toWorld, zoomedAt, type Margins, type Size, type View } from './camera';
import { Mounting } from './mounting';
import { Nodes } from './nodes';
import { drawOverview } from './overview';
import { readPaint, type Paint } from './paint';

export interface Layers {
  surface: HTMLElement;
  world: HTMLElement;
  top: HTMLElement;
  overview: HTMLCanvasElement;
}

const OVERVIEW_UNDER = 0.25;
const DOTS = 24;

export class Engine {
  readonly doc: BoardDoc;
  readonly nodes: Nodes;
  /** The view moved or the size of the screen changed. */
  readonly moved = new Emitter<View>();
  view: View = { x: 0, y: 0, z: 1 };
  size: Size = { width: 0, height: 0 };
  #layers: Layers | null = null;
  #paint: Paint | null = null;
  #list: BoardElement[] = [];
  readonly #mounted = new Emitter<null>();
  readonly #mounting: Mounting;

  constructor(doc: BoardDoc) {
    this.doc = doc;
    this.nodes = new Nodes(doc);
    this.#mounting = new Mounting({ near: (box) => doc.query(box).map(({ id }) => id), changed: () => this.#relist() });
  }

  /** Takes the layers of a surface; the answer lets them go. */
  attach(layers: Layers): () => void {
    this.#layers = layers;
    const watch = new ResizeObserver(() => this.#resized());
    watch.observe(layers.surface);
    const stop = this.doc.changed.on(() => this.#changed());
    this.#resized();
    return () => {
      watch.disconnect();
      stop();
      this.#mounting.dispose();
      this.#layers = null;
    };
  }

  /** The elements to draw, for useSyncExternalStore. */
  subscribe = (listener: () => void): (() => void) => this.#mounted.on(listener);
  mounted = (): BoardElement[] => this.#list;

  pin(ids: ReadonlySet<string>): void {
    this.#mounting.pinned = ids;
    this.#mounting.update(this.seen(), true);
    this.#drawOverview();
  }

  seen(): Box {
    return seen(this.view, this.size);
  }

  onScreen(box: Box): Box {
    return toScreen(this.view, box);
  }

  /** The point of the board under a point of the window. */
  pointAt(clientX: number, clientY: number): Point {
    return toWorld(this.view, this.localAt(clientX, clientY));
  }

  /** The point of the surface under a point of the window. */
  localAt(clientX: number, clientY: number): Point {
    const rect = this.#layers?.surface.getBoundingClientRect();
    return [clientX - (rect?.left ?? 0), clientY - (rect?.top ?? 0)];
  }

  show(view: View): void {
    this.view = { ...view, z: clampZoom(view.z) };
    this.#apply();
  }

  panBy(dx: number, dy: number): void {
    this.show({ ...this.view, x: this.view.x + dx, y: this.view.y + dy });
  }

  /** Around a point of the surface, or its middle. */
  zoomTo(z: number, at: Point = [this.size.width / 2, this.size.height / 2]): void {
    this.show(zoomedAt(this.view, z, at));
  }

  /** Shows these elements, or all of them. */
  fit(ids?: Iterable<string>, margins?: Margins): void {
    const shown = ids ? [...ids] : this.doc.all().flatMap(({ id, hidden }) => (hidden ? [] : [id]));
    const boxes = shown.flatMap((id) => listed(this.doc.boxOf(id)));
    const box = around(boxes);
    if (box && this.size.width > 0) this.show(fitted(box, this.size, margins));
  }

  setPaper(paper: Paper): void {
    const surface = this.#layers?.surface;
    if (surface) surface.dataset['paper'] = paper;
  }

  /** The colours as they are now; read again after the theme changes. */
  paint(): Paint | null {
    if (!this.#paint && this.#layers) this.#paint = readPaint(this.#layers.surface);
    return this.#paint;
  }

  #resized(): void {
    const surface = this.#layers?.surface;
    if (!surface) return;
    this.size = { width: surface.clientWidth, height: surface.clientHeight };
    this.#apply();
  }

  #apply(): void {
    const layers = this.#layers;
    if (!layers) return;
    const { x, y, z } = this.view;
    const transform = `translate(${x}px, ${y}px) scale(${z})`;
    layers.world.style.transform = transform;
    layers.top.style.transform = transform;
    // Handles keep their size: only the few things over the world read the zoom.
    layers.top.style.setProperty('--wb-zoom', String(z));
    const step = DOTS * z * (z < 0.5 ? 4 : 1);
    layers.surface.style.backgroundPosition = `${x}px ${y}px`;
    layers.surface.style.backgroundSize = `${step}px ${step}px`;
    this.#mounting.isOverview = z < OVERVIEW_UNDER;
    this.#mounting.update(this.seen());
    this.#drawOverview();
    this.moved.emit(this.view);
  }

  #changed(): void {
    this.#mounting.update(this.seen(), true);
    this.#drawOverview();
  }

  #relist(): void {
    this.#list = [...this.#mounting.ids].flatMap((id) => this.doc.get(id) ?? []);
    this.#mounted.emit(null);
    this.#drawOverview();
  }

  /** The canvas covers the world from far, and stays until the DOM is all back. */
  #drawOverview(): void {
    const canvas = this.#layers?.overview;
    if (!canvas) return;
    const isShown = this.#mounting.isOverview || (!canvas.hidden && !this.#mounting.isSettled);
    if (isShown && canvas.hidden) this.#paint = null;
    canvas.hidden = !isShown;
    const paint = isShown ? this.paint() : null;
    if (paint) drawOverview(canvas, this.doc, { view: this.view, size: this.size, paint });
  }
}
