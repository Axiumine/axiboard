// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the minimap's tests share: an editor with the minimap and a made-up layout (jsdom has none), and a canvas
// that records what is filled on it (jsdom draws nothing).
import { vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { ensureSyntaxTree } from '@codemirror/language';
import type { BlockInfo } from '@codemirror/view';
import { MinimapView, minimap } from '../../src/renderer/editor/minimap';
import { partly, unchecked } from '../stand-in';

/** What the canvas was told: each filled rectangle with its colour and the pass it belongs to. */
export interface Fill {
  style: string;
  layer: 'plain' | 'token' | 'solid';
  rect: number[];
}

export const fills: Fill[] = [];

/** The opacity of the minimap's passes: the dimmed text, the tokens over it, and the marks at full strength. */
function layerOf(alpha: number): Fill['layer'] {
  if (alpha < 0.5) return 'plain';
  return alpha < 1 ? 'token' : 'solid';
}

export const context = {
  fillStyle: '',
  globalAlpha: 1,
  fillRect(...rect: number[]) {
    fills.push({ style: this.fillStyle, layer: layerOf(this.globalAlpha), rect });
  },
  clearRect: vi.fn(),
  setTransform: vi.fn(),
};

/** Before each test: nothing recorded, and the canvases of the page give this context. */
export function installCanvas(): void {
  fills.length = 0;
  context.fillStyle = '';
  context.globalAlpha = 1;
  context.clearRect.mockClear();
  context.setTransform.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(partly<CanvasRenderingContext2D>(context));
  Range.prototype.getClientRects = () => partly<DOMRectList>([]);
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}

export const LINE = 20;
const views: EditorView[] = [];

/** After each test: the editors closed. */
export function closeEditors(): void {
  for (const view of views.splice(0)) view.destroy();
}

export interface Layout {
  width?: number;
  height?: number;
  scrollTop?: number;
  scrollHeight?: number;
}

/** An editor with the minimap and a made-up layout: the scroller `height` px tall, scrolled `scrollTop` px. */
export function open(doc: string, { extensions = [] as Extension[], width = 600, height = 100, scrollTop = 0, scrollHeight = 1000 }: Layout & { extensions?: Extension[] } = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({ state: EditorState.create({ doc, extensions: [minimap(), ...extensions] }), parent: host });
  views.push(view);
  const layout = { width, height, scrollTop, scrollHeight };
  const scroller = view.scrollDOM;
  Object.defineProperty(view.dom, 'clientWidth', { get: () => layout.width, configurable: true });
  Object.defineProperty(scroller, 'clientHeight', { get: () => layout.height, configurable: true });
  Object.defineProperty(scroller, 'scrollHeight', { get: () => layout.scrollHeight, configurable: true });
  Object.defineProperty(scroller, 'offsetTop', { value: 7, configurable: true });
  scroller.scrollTop = layout.scrollTop;
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, layout.width, layout.height);
  Object.defineProperty(view, 'documentTop', { get: () => -scroller.scrollTop, configurable: true });
  const blockOf = (number: number) => {
    const line = view.state.doc.line(number);
    return partly<BlockInfo>({ from: line.from, to: line.to, top: (number - 1) * LINE, bottom: number * LINE, height: LINE });
  };
  view.lineBlockAtHeight = (h: number) => blockOf(Math.min(view.state.doc.lines, Math.floor(h / LINE) + 1));
  return { view, layout, scroller };
}

/** The minimap plugin of an editor. */
export function findPlugin(view: EditorView): MinimapView {
  const plugin = unchecked<{ plugins: { value?: unknown }[] }>(view)
    .plugins.map((p) => p.value)
    .find((v) => v instanceof MinimapView);
  if (!plugin) throw new Error('the editor has no minimap');
  return plugin;
}

/** Have the whole text parsed, whatever the time a cold parser takes, and the editor's state hold the tree. */
export function parsed(view: EditorView): EditorView {
  if (!ensureSyntaxTree(view.state, view.state.doc.length, 5000)) throw new Error('the tree is not complete');
  view.dispatch({});
  return view;
}

/** Make the editor measure and draw now. */
export function draw(view: EditorView): MinimapView {
  const plugin = findPlugin(view);
  plugin.draw(plugin.measure(view));
  return plugin;
}
