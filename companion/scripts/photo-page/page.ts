// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page the photo editor's WebView loads (src/components/photos/PhotoEditor.tsx):
// a canvas with the photo, its crop and what is drawn on it, bundled into one
// inline script by scripts/build-photo-html.mjs. The bars around it are the
// app's own.
//
// The app calls window.ax.* through injectJavaScript; a photo is known by the
// `key` the app gives it, and several can be open, each with its own edits:
//   begin(key, type), part(key, base64), end(key)   a photo, in pieces
//   show(key)                   the one on screen
//   tool('pen' | 'arrow' | 'circle' | 'box' | 'crop'), color(css), size(px on screen)
//   undo(), redo(), turn(), uncrop()
//   save(key)                   the photo as edited, as a JPEG
// The page answers with postMessage({ type, ... }):
//   ready                       it can take calls
//   shown { key }               a photo is on screen
//   failed { key }              it could not be read
//   state { key, canUndo, canRedo, edited, cropped }   after every change
//   part { key, data }, saved { key }   the JPEG in base64, in pieces, then its end

import { arrowHead, between, did, dragCrop, fit, handleAt, isDrawn, isEdited, pinch, redone, sameRect, startHistory, toPhoto, toScreen, turnEdits, turnedSize, undone, whole, wholePixels, type Edits, type Handle, type History, type Mark, type Point, type Shape, type Size, type View } from './geometry';

type Open = { image: HTMLImageElement; type: string; pieces: string[]; history: History | null };
type PageWindow = Window & { ReactNativeWebView?: { postMessage: (data: string) => void }; ax?: object };

const post = (message: object) => (window as PageWindow).ReactNativeWebView?.postMessage(JSON.stringify(message));

/** Room around the photo: the crop's handles stand out of it. */
const MARGIN = 22;
/** How far from a handle a finger still takes it, and the smallest crop, in points of the screen. */
const REACH = 26;
const LEAST_CROP = 44;
const MOST_ZOOM = 8;
const JPEG_QUALITY = 0.88;
/** A photo of some megabytes does not cross in one message on every phone. */
const PIECE = 512 * 1024;

const canvas = document.getElementById('photo') as HTMLCanvasElement;
const context = canvas.getContext('2d')!;
const photos = new Map<string, Open>();
let key = '';
let tool: Shape | 'crop' = 'pen';
let color = '#ff3b30';
let size = 6;
let screen: Size = { width: 1, height: 1 };
let view: View = { scale: 1, x: 0, y: 0 };

const now = () => photos.get(key);
const sizeOf = (open: Open, edits: Edits): Size => turnedSize({ width: open.image.naturalWidth, height: open.image.naturalHeight }, edits.turns);

// --- Drawing ---

function drawPhoto(to: CanvasRenderingContext2D, { image }: Open, turns: number) {
  const { naturalWidth: width, naturalHeight: height } = image;
  to.save();
  if (turns === 1) to.transform(0, 1, -1, 0, height, 0);
  else if (turns === 2) to.transform(-1, 0, 0, -1, width, height);
  else if (turns === 3) to.transform(0, -1, 1, 0, 0, width);
  to.drawImage(image, 0, 0);
  to.restore();
}

function drawMark(to: CanvasRenderingContext2D, { shape, color: ink, width, points }: Mark) {
  const [first] = points;
  const last = points.at(-1);
  if (!first || !last) return;
  to.strokeStyle = to.fillStyle = ink;
  to.lineWidth = width;
  to.lineCap = to.lineJoin = 'round';
  to.beginPath();
  if (shape === 'pen') {
    if (points.length < 3) {
      to.moveTo(first.x, first.y);
      // A line of no length is a dot, with a round cap.
      to.lineTo(last.x, last.y + (points.length === 1 ? 0.01 : 0));
    } else {
      // Through the middle of each two points, so that a quick stroke has no corners.
      to.moveTo(first.x, first.y);
      for (let i = 1; i < points.length - 1; i++) {
        to.quadraticCurveTo(points[i].x, points[i].y, (points[i].x + points[i + 1].x) / 2, (points[i].y + points[i + 1].y) / 2);
      }
      to.lineTo(last.x, last.y);
    }
    to.stroke();
    return;
  }
  if (shape === 'arrow') {
    const { tip, barbs, neck } = arrowHead(first, last, width);
    to.moveTo(first.x, first.y);
    to.lineTo(neck.x, neck.y);
    to.stroke();
    to.beginPath();
    to.moveTo(tip.x, tip.y);
    to.lineTo(barbs[0].x, barbs[0].y);
    to.lineTo(barbs[1].x, barbs[1].y);
    to.closePath();
    to.fill();
    return;
  }
  const { x, y, width: w, height: h } = between(first, last);
  if (shape === 'circle') to.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else to.rect(x, y, w, h);
  to.stroke();
}

function drawCrop(to: CanvasRenderingContext2D, edits: Edits) {
  const a = toScreen(edits.crop, view);
  const w = edits.crop.width * view.scale;
  const h = edits.crop.height * view.scale;
  to.fillStyle = 'rgba(0,0,0,0.6)';
  to.beginPath();
  to.rect(0, 0, screen.width, screen.height);
  to.rect(a.x, a.y, w, h);
  to.fill('evenodd');
  to.strokeStyle = 'rgba(255,255,255,0.35)';
  to.lineWidth = 1;
  to.beginPath();
  for (const part of [1 / 3, 2 / 3]) {
    to.moveTo(a.x + w * part, a.y);
    to.lineTo(a.x + w * part, a.y + h);
    to.moveTo(a.x, a.y + h * part);
    to.lineTo(a.x + w, a.y + h * part);
  }
  to.stroke();
  to.strokeStyle = '#fff';
  to.strokeRect(a.x, a.y, w, h);
  // The corners, where a finger takes it.
  to.lineWidth = 4;
  to.lineCap = 'square';
  const arm = Math.min(20, w / 3, h / 3);
  to.beginPath();
  for (const [x, dx] of [
    [a.x, 1],
    [a.x + w, -1],
  ]) {
    for (const [y, dy] of [
      [a.y, 1],
      [a.y + h, -1],
    ]) {
      to.moveTo(x + dx * arm, y);
      to.lineTo(x, y);
      to.lineTo(x, y + dy * arm);
    }
  }
  to.stroke();
}

let asked = false;
function redraw() {
  if (asked) return;
  asked = true;
  requestAnimationFrame(() => {
    asked = false;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, screen.width, screen.height);
    const open = now();
    if (!open?.history) return;
    const edits = live ?? open.history.now;
    context.save();
    context.transform(view.scale, 0, 0, view.scale, view.x, view.y);
    if (tool !== 'crop') {
      context.beginPath();
      context.rect(edits.crop.x, edits.crop.y, edits.crop.width, edits.crop.height);
      context.clip();
    }
    drawPhoto(context, open, edits.turns);
    for (const mark of edits.marks) drawMark(context, mark);
    if (drawing) drawMark(context, drawing);
    context.restore();
    if (tool === 'crop') drawCrop(context, edits);
  });
}

/** The photo as large as it fits: all of it to crop it, else what is kept. */
function refit() {
  const open = now();
  if (open?.history) {
    const edits = open.history.now;
    view = fit(tool === 'crop' ? whole(sizeOf(open, edits)) : edits.crop, screen, MARGIN);
  }
  redraw();
}

function say() {
  const open = now();
  if (!open?.history) return;
  const { past, now: edits, future } = open.history;
  const photo = { width: open.image.naturalWidth, height: open.image.naturalHeight };
  post({ type: 'state', key, canUndo: past.length > 0, canRedo: future.length > 0, edited: isEdited(edits, photo), cropped: !sameRect(edits.crop, whole(sizeOf(open, edits))) });
}

function change(next: (history: History, open: Open) => History) {
  const open = now();
  if (!open?.history) return;
  const before = open.history;
  open.history = next(before, open);
  // Another shape or side of the photo is another place on screen; a stroke leaves the zoom alone.
  if (before.now.turns !== open.history.now.turns || !sameRect(before.now.crop, open.history.now.crop)) refit();
  else redraw();
  say();
}

// --- Fingers ---

const fingers = new Map<number, Point>();
/** The stroke or shape under the finger. */
let drawing: Mark | null = null;
/** The edits while the crop is dragged: one step to undo, once it is let go. */
let live: Edits | null = null;
let held: { handle: Handle; from: Point; crop: Edits['crop'] } | null = null;
let zooming: { view: View; from: [Point, Point]; least: number } | null = null;

const at = (event: PointerEvent): Point => ({ x: event.offsetX, y: event.offsetY });

function letGo() {
  drawing = live = null;
  held = null;
}

canvas.addEventListener('pointerdown', (event) => {
  const open = now();
  if (!open?.history || (event.pointerType === 'mouse' && event.button !== 0)) return;
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  fingers.set(event.pointerId, at(event));
  if (fingers.size === 2) {
    // The second finger makes it a pinch: what the first began is not meant.
    letGo();
    const edits = open.history.now;
    const least = fit(tool === 'crop' ? whole(sizeOf(open, edits)) : edits.crop, screen, MARGIN).scale;
    zooming = { view, from: [...fingers.values()] as [Point, Point], least };
    redraw();
    return;
  }
  if (fingers.size > 2) return;
  const point = at(event);
  if (tool === 'crop') {
    const { crop } = open.history.now;
    const corner = toScreen(crop, view);
    const handle = handleAt({ ...corner, width: crop.width * view.scale, height: crop.height * view.scale }, point, REACH);
    held = handle && { handle, from: point, crop };
    return;
  }
  drawing = { shape: tool, color, width: size / view.scale, points: [toPhoto(point, view)] };
  redraw();
});

canvas.addEventListener('pointermove', (event) => {
  if (!fingers.has(event.pointerId)) return;
  fingers.set(event.pointerId, at(event));
  const open = now();
  if (!open?.history) return;
  if (zooming) {
    if (fingers.size === 2) {
      view = pinch(zooming.view, zooming.from, [...fingers.values()] as [Point, Point], zooming.least, zooming.least * MOST_ZOOM);
      redraw();
    }
    return;
  }
  if (held) {
    const by = { x: (event.offsetX - held.from.x) / view.scale, y: (event.offsetY - held.from.y) / view.scale };
    live = { ...open.history.now, crop: dragCrop(held.crop, held.handle, by, sizeOf(open, open.history.now), LEAST_CROP / view.scale) };
    redraw();
    return;
  }
  if (!drawing) return;
  if (drawing.shape === 'pen') {
    // Every place the finger went between two frames.
    const went = event.getCoalescedEvents?.() ?? [];
    for (const each of went.length ? went : [event]) drawing.points.push(toPhoto(at(each), view));
  } else {
    drawing.points = [drawing.points[0], toPhoto(at(event), view)];
  }
  redraw();
});

function lifted(event: PointerEvent) {
  if (!fingers.delete(event.pointerId)) return;
  if (zooming) {
    if (fingers.size > 0) return;
    const { least } = zooming;
    zooming = null;
    // Back to all of it: the photo may have been left half out of sight.
    if (view.scale <= least * 1.02) refit();
    return;
  }
  const open = now();
  const mark = drawing;
  const cropped = live;
  letGo();
  if (event.type === 'pointercancel' || !open?.history) return redraw();
  if (mark && isDrawn(mark)) change((history) => did(history, { ...history.now, marks: [...history.now.marks, mark] }));
  else if (cropped && !sameRect(cropped.crop, open.history.now.crop)) change((history) => did(history, cropped));
  else redraw();
}
canvas.addEventListener('pointerup', lifted);
canvas.addEventListener('pointercancel', lifted);
// A long press on a phone would choose the canvas, or open its menu.
for (const name of ['contextmenu', 'selectstart', 'dragstart']) document.addEventListener(name, (event) => event.preventDefault());

// --- Saving ---

function save(which: string) {
  const open = photos.get(which);
  if (!open?.history) return post({ type: 'failed', key: which });
  const edits = open.history.now;
  const crop = wholePixels(edits.crop, sizeOf(open, edits));
  const paper = document.createElement('canvas');
  paper.width = crop.width;
  paper.height = crop.height;
  const to = paper.getContext('2d')!;
  // A JPEG has no transparency: a PNG's would be black.
  to.fillStyle = '#fff';
  to.fillRect(0, 0, crop.width, crop.height);
  to.translate(-crop.x, -crop.y);
  drawPhoto(to, open, edits.turns);
  for (const mark of edits.marks) drawMark(to, mark);
  const data = paper.toDataURL('image/jpeg', JPEG_QUALITY);
  const start = data.indexOf(',') + 1;
  if (!data.startsWith('data:image/jpeg') || start >= data.length) return post({ type: 'failed', key: which });
  for (let i = start; i < data.length; i += PIECE) post({ type: 'part', key: which, data: data.slice(i, i + PIECE) });
  post({ type: 'saved', key: which });
}

// --- What the app asks ---

(window as PageWindow).ax = {
  begin(which: string, type: string) {
    photos.set(which, { image: new Image(), type, pieces: [], history: null });
  },
  part(which: string, base64: string) {
    photos.get(which)?.pieces.push(base64);
  },
  end(which: string) {
    const open = photos.get(which);
    if (!open) return;
    const { image } = open;
    image.onload = () => {
      open.history = startHistory({ width: image.naturalWidth, height: image.naturalHeight });
      if (which !== key) return;
      refit();
      post({ type: 'shown', key });
      say();
    };
    image.onerror = () => post({ type: 'failed', key: which });
    image.src = `data:${open.type};base64,${open.pieces.join('')}`;
    open.pieces = [];
  },
  show(which: string) {
    key = which;
    letGo();
    refit();
    if (!now()?.history) return;
    post({ type: 'shown', key });
    say();
  },
  tool(next: Shape | 'crop') {
    const other = (next === 'crop') !== (tool === 'crop');
    tool = next;
    letGo();
    if (other) refit();
    else redraw();
  },
  color(next: string) {
    color = next;
  },
  size(next: number) {
    size = next;
  },
  undo() {
    change(undone);
  },
  redo() {
    change(redone);
  },
  turn() {
    change((history, open) => did(history, turnEdits(history.now, sizeOf(open, history.now))));
  },
  uncrop() {
    change((history, open) => {
      const all = whole(sizeOf(open, history.now));
      return sameRect(history.now.crop, all) ? history : did(history, { ...history.now, crop: all });
    });
  },
  save,
};

function resized() {
  const box = document.documentElement;
  screen = { width: Math.max(1, box.clientWidth), height: Math.max(1, box.clientHeight) };
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(screen.width * ratio);
  canvas.height = Math.round(screen.height * ratio);
  refit();
}
window.addEventListener('resize', resized);
resized();
post({ type: 'ready' });
