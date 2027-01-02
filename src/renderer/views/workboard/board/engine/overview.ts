// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// overview.ts — the board seen from far, under a quarter of its size: a block of colour for each element and a line for each
// connector, on one canvas.
import type { BoardElement, ElementWith } from '../../../../../../shared/src/workboard/types';
import { wirePath, type WirePath } from '../../../../../../shared/src/workboard/wires';
import type { BoardDoc } from '../model/doc';
import { seen, type Size, type View } from './camera';
import type { Paint } from './paint';

function fillOf(element: BoardElement, paint: Paint): string {
  if (element.kind === 'sticky') return paint.fill(element.props.color);
  if (element.kind === 'shape') return element.props.fill === 'none' ? paint.fill('gray') : paint.fill(element.props.fill);
  if (element.kind === 'frame') return paint.veil;
  return element.kind === 'text' ? paint.faint : paint.block;
}

function trace(pen: CanvasRenderingContext2D, { kind, points }: WirePath): void {
  const [first, ...rest] = points;
  if (!first) return;
  pen.beginPath();
  pen.moveTo(...first);
  const [a, b, c] = rest;
  if (kind === 'curve' && a && b && c) pen.bezierCurveTo(...a, ...b, ...c);
  else for (const point of rest) pen.lineTo(...point);
  pen.stroke();
}

function drawWire(pen: CanvasRenderingContext2D, doc: BoardDoc, element: ElementWith<'connector'>, paint: Paint): void {
  const path = wirePath(element.props, (id) => doc.get(id)?.box);
  pen.strokeStyle = paint.faint;
  if (path) trace(pen, path);
}

export function drawOverview(canvas: HTMLCanvasElement, doc: BoardDoc, { view, size, paint }: { view: View; size: Size; paint: Paint }): void {
  const pen = canvas.getContext('2d');
  if (!pen) return;
  const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
  const width = Math.round(size.width * ratio);
  const height = Math.round(size.height * ratio);
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, width, height);
  pen.setTransform(view.z * ratio, 0, 0, view.z * ratio, view.x * ratio, view.y * ratio);
  pen.lineWidth = 1 / view.z;
  const elements = doc.query(seen(view, size)).sort((a, b) => doc.rank(a.id) - doc.rank(b.id));
  for (const element of elements) {
    if (element.hidden || element.kind === 'group') continue;
    if (element.kind === 'connector') drawWire(pen, doc, element, paint);
    else {
      pen.fillStyle = fillOf(element, paint);
      pen.fillRect(...element.box);
    }
  }
}
