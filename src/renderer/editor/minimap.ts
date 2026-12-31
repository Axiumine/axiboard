// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The minimap, as VS Code's: the whole file drawn small at the right of the
// editor, each line LINE_HEIGHT pixels high and each character a pixel wide,
// in the colours of its tokens. A translucent slider shows the part on screen:
// drag it to scroll, or click elsewhere to go there. Marks on it: the matches
// of the find bar (the current one brighter), the changes of a diff (a strip on
// the left: added, changed, deleted), the errors and warnings, the selections.
// When the file is taller than the minimap, the minimap scrolls with the
// editor, in proportion. It sits beside the scroller, which makes room for it,
// so that no text ever goes under it; the wheel over it scrolls the text. It is
// not drawn in an editor narrower than MIN_EDITOR_WIDTH.
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import type { EditorState, Extension } from '@codemirror/state';
import { syntaxTree, highlightingFor } from '@codemirror/language';
import { getStyleTags } from '@lezer/highlight';
import { getChunks } from '@codemirror/merge';
import { forEachDiagnostic } from '@codemirror/lint';
import { searchState } from './find';
import { THEME_EVENT } from './theme';
import { effectsOf } from './effects';
import { present } from '../../common/present';

/** The minimap's own scroll, slider and drawn lines (minimapLayout). */
interface MinimapLayout {
  offset: number;
  sliderTop: number;
  sliderHeight: number;
  firstDrawn: number;
  lastDrawn: number;
  total: number;
}

interface MinimapLayoutInput {
  lines: number;
  height: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  firstVisible: number;
  lastVisible: number;
  lineHeight?: number;
}

/** A find match as the minimap draws it. */
interface SearchMark {
  line: number;
  fromCol: number;
  toCol: number;
  active: boolean;
}
/** A change of a diff as the minimap draws it. */
interface DiffMark {
  fromLine: number;
  toLine: number;
  kind: 'added' | 'changed' | 'deleted';
}
/** An error or a warning as the minimap draws it. */
interface DiagnosticMark {
  fromLine: number;
  toLine: number;
  severity: 'error' | 'warning';
}

/** What the minimap's measure step reads: nothing but `shown` when the editor is too narrow. */
type Measured =
  | { shown: false }
  | {
      shown: true;
      top: number;
      height: number;
      dpr: number;
      layout: MinimapLayout;
      textColor: string;
    };

/** What the minimap reads of the find bar's state (find.ts, searchState). */
interface SearchStateLike {
  matches?: { from: number; to: number }[];
}

const WIDTH = 80;
const LINE_HEIGHT = 2;
const CHAR_WIDTH = 1;
const MIN_EDITOR_WIDTH = 420;
const MAX_COLUMNS = Math.floor((WIDTH - 6) / CHAR_WIDTH);

const COLORS = {
  added: '#50fa7b',
  changed: '#8be9fd',
  deleted: '#ff5555',
  match: 'rgba(234, 165, 73, 0.75)',
  matchActive: '#EAA549',
  error: '#ff5555',
  warning: '#f1fa8c',
  selection: 'rgba(255, 255, 255, 0.18)',
  slider: 'rgba(255, 255, 255, 0.10)',
  sliderActive: 'rgba(255, 255, 255, 0.18)',
};

// An app theme's colours for the canvas, from its variables (app-theme.js); the ones above without one.
const THEME_VARIABLES: Record<string, string> = {
  added: '--cm-minimap-added',
  changed: '--cm-minimap-changed',
  deleted: '--cm-minimap-deleted',
  match: '--cm-search-match',
  matchActive: '--cm-search-match-selected',
  error: '--cm-minimap-deleted',
  warning: '--cm-minimap-warning',
  selection: '--cm-minimap-selection',
};

function canvasColors(): typeof COLORS {
  const style = getComputedStyle(document.documentElement);
  const themed = Object.entries(THEME_VARIABLES).map(([name, variable]): [string, string] => [name, style.getPropertyValue(variable).trim()]);
  return { ...COLORS, ...Object.fromEntries(themed.filter(([, value]) => value)) };
}

// ── Where things are: pure, so the tests can check them ────────────

/**
 * The minimap's place for an editor: `lines` in the file, the minimap's
 * `height`, the editor's scroll (`scrollTop`, `scrollHeight`, `clientHeight`)
 * and the first and last lines on screen. Returns the minimap's own scroll
 * (`offset`, in pixels), the slider (`sliderTop`, `sliderHeight`) and the
 * lines it draws (`firstDrawn`, `lastDrawn`, 1-based).
 */
function minimapLayout({ lines, height, scrollTop, scrollHeight, clientHeight, firstVisible, lastVisible, lineHeight = LINE_HEIGHT }: MinimapLayoutInput): MinimapLayout {
  const total = lines * lineHeight;
  const scrollable = Math.max(0, scrollHeight - clientHeight);
  const fraction = scrollable > 0 ? Math.min(1, Math.max(0, scrollTop / scrollable)) : 0;
  const offset = total > height ? Math.round(fraction * (total - height)) : 0;
  const sliderTop = (firstVisible - 1) * lineHeight - offset;
  const sliderHeight = Math.max(lineHeight * 2, (lastVisible - firstVisible + 1) * lineHeight);
  const firstDrawn = Math.max(1, Math.floor(offset / lineHeight) + 1);
  const lastDrawn = Math.min(lines, Math.ceil((offset + height) / lineHeight));
  return { offset, sliderTop, sliderHeight, firstDrawn, lastDrawn, total };
}

/** The line (1-based) at `y` pixels from the minimap's top. */
function lineAtY(layout: MinimapLayout, y: number, lines: number, lineHeight = LINE_HEIGHT): number {
  return Math.max(1, Math.min(lines, Math.floor((y + layout.offset) / lineHeight) + 1));
}

/** The find bar's matches as [{ line, fromCol, toCol, active }]. */
function searchMarks(state: EditorState): SearchMark[] {
  const search = state.field(searchState, false) as SearchStateLike | null | undefined;
  if (!search || !search.matches || !search.matches.length) return [];
  const sel = state.selection.main;
  return search.matches.map((m) => {
    const line = state.doc.lineAt(m.from);
    return { line: line.number, fromCol: m.from - line.from, toCol: Math.max(m.from - line.from + 1, Math.min(line.length, m.to - line.from)), active: m.from === sel.from && m.to === sel.to };
  });
}

/**
 * A diff's changes in this editor's text as [{ fromLine, toLine, kind }]:
 * 'added' and 'changed' lines, and 'deleted' where lines went (one line).
 */
function diffMarks(state: EditorState): DiffMark[] {
  const result = getChunks(state);
  if (!result || !result.chunks.length || result.side === 'a') return [];
  const doc = state.doc;
  return result.chunks.map((chunk) => {
    const fromLine = doc.lineAt(Math.min(chunk.fromB, doc.length)).number;
    if (chunk.fromB >= chunk.toB) return { fromLine, toLine: fromLine, kind: 'deleted' };
    const toLine = doc.lineAt(Math.max(chunk.fromB, Math.min(chunk.toB, doc.length) - 1)).number;
    return { fromLine, toLine, kind: chunk.fromA >= chunk.toA ? 'added' : 'changed' };
  });
}

/** The errors and warnings as [{ fromLine, toLine, severity }]. */
function diagnosticMarks(state: EditorState): DiagnosticMark[] {
  const marks: DiagnosticMark[] = [];
  forEachDiagnostic(state, (d, from, to) => {
    marks.push({ fromLine: state.doc.lineAt(from).number, toLine: state.doc.lineAt(Math.max(from, to)).number, severity: d.severity === 'error' ? 'error' : 'warning' });
  });
  return marks;
}

// ── Drawing ─────────────────────────────────────────────────────────

const minimapTheme = EditorView.theme({
  '.cm-minimap': {
    position: 'absolute',
    right: 0,
    width: `${WIDTH}px`,
    zIndex: 3,
    cursor: 'default',
    backgroundColor: 'var(--cm-minimap-bg, #22232e)',
    borderLeft: '1px solid var(--cm-border, rgba(255, 255, 255, 0.05))',
    boxSizing: 'border-box',
    // The canvas is as wide as the minimap, border included: its last (empty) column is clipped.
    overflow: 'hidden',
  },
  '.cm-minimap canvas': { display: 'block' },
  '.cm-minimap-slider': {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: `var(--cm-minimap-slider, ${COLORS.slider})`,
    opacity: 0,
    transition: 'opacity 0.15s',
  },
  '.cm-minimap:hover .cm-minimap-slider, .cm-minimap-slider.cm-minimap-dragging': { opacity: 1 },
  '.cm-minimap-slider.cm-minimap-dragging': { backgroundColor: `var(--cm-minimap-slider-active, ${COLORS.sliderActive})` },
  '.cm-minimap-probe': { display: 'none' },
});

/** The selected lines, as far as they are drawn, in the fill the context has. */
function drawSelections(ctx: CanvasRenderingContext2D, state: EditorState, layout: MinimapLayout, y: (line: number) => number): void {
  for (const range of state.selection.ranges) {
    if (range.empty) continue;
    const from = state.doc.lineAt(range.from).number;
    const to = state.doc.lineAt(range.to).number;
    if (to < layout.firstDrawn || from > layout.lastDrawn) continue;
    ctx.fillRect(4, y(from), WIDTH - 4, (to - from + 1) * LINE_HEIGHT);
  }
}

/** The column after the character `code` written at column `col`: a tab goes to the next multiple of four. */
const columnAfter = (col: number, code: number): number => col + (code === 9 ? 4 - (col % 4) : 1);

/** The column where the character at `index` of a line starts. */
function columnAt(text: string, index: number): number {
  let col = 0;
  for (let i = 0; i < index; i++) col = columnAfter(col, text.charCodeAt(i));
  return col;
}
const isBlank = (code: number): boolean => code === 32 || code === 9;

/** A run of characters as one block, from column `from` to column `to`, as far as the minimap is wide. */
function fillRun(ctx: CanvasRenderingContext2D, from: number, to: number, top: number): void {
  if (from < MAX_COLUMNS) ctx.fillRect(4 + from * CHAR_WIDTH, top, (Math.min(to, MAX_COLUMNS) - from) * CHAR_WIDTH, LINE_HEIGHT - 0.5);
}

class MinimapView {
  declare view: EditorView;
  declare dom: HTMLDivElement;
  declare canvas: HTMLCanvasElement;
  declare slider: HTMLDivElement;
  declare probe: HTMLSpanElement;
  declare colors: Map<string, string>;
  declare palette: typeof COLORS | null;
  declare layout: MinimapLayout | null;
  declare onTheme: () => void;
  declare onScroll: () => void;

  constructor(view: EditorView) {
    this.view = view;
    this.dom = document.createElement('div');
    this.dom.className = 'cm-minimap';
    this.dom.setAttribute('aria-hidden', 'true');
    this.canvas = document.createElement('canvas');
    this.slider = document.createElement('div');
    this.slider.className = 'cm-minimap-slider';
    this.probe = document.createElement('span');
    this.probe.className = 'cm-minimap-probe';
    this.dom.append(this.canvas, this.slider, this.probe);
    view.dom.appendChild(this.dom);
    // Room at once, for a scroll to the cursor that comes before the first measure.
    this.makeRoom(true);
    this.colors = new Map(); // highlight class → its colour
    this.palette = null; // the canvas's own colours, read once per app theme
    this.layout = null;
    this.onTheme = () => {
      this.colors.clear();
      this.palette = null;
      this.schedule();
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener(THEME_EVENT, this.onTheme);
    this.onScroll = () => this.schedule();
    view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
    this.dom.addEventListener('pointerdown', (e: PointerEvent) => this.pointerDown(e));
    this.dom.addEventListener('wheel', (e: WheelEvent) => this.wheel(e), { passive: false });
    this.schedule();
  }

  /** The scroller ends where the minimap starts, or fills the editor without one. */
  makeRoom(shown: boolean): void {
    this.view.scrollDOM.style.marginRight = shown ? `${WIDTH}px` : '';
  }

  /** The wheel over the minimap scrolls the text; at its end, whatever is around the editor. */
  wheel(event: WheelEvent): void {
    if (event.ctrlKey) return;
    const scroller = this.view.scrollDOM;
    const { scrollTop, scrollLeft } = scroller;
    scroller.scrollBy(event.deltaX, event.deltaY);
    if (scroller.scrollTop !== scrollTop || scroller.scrollLeft !== scrollLeft) event.preventDefault();
  }

  update(update: ViewUpdate): void {
    if (update.docChanged || update.viewportChanged || update.geometryChanged || update.selectionSet || update.focusChanged || update.transactions.some((tr) => effectsOf(tr).length || tr.reconfigured) || syntaxTree(update.startState) !== syntaxTree(update.state)) this.schedule();
  }

  schedule(): void {
    this.view.requestMeasure({ key: this, read: (view: EditorView) => this.measure(view), write: (measured: Measured) => this.draw(measured) });
  }

  measure(view: EditorView): Measured {
    const scroller = view.scrollDOM;
    const shown = view.dom.clientWidth >= MIN_EDITOR_WIDTH;
    if (!shown) return { shown };
    const height = scroller.clientHeight;
    // documentTop already follows the scroll: the document's height at the scroller's top edge.
    const visibleTop = scroller.getBoundingClientRect().top - view.documentTop;
    const top = view.lineBlockAtHeight(Math.max(0, visibleTop + 1));
    const bottom = view.lineBlockAtHeight(Math.max(0, visibleTop + height - 1));
    const doc = view.state.doc;
    return {
      shown,
      top: scroller.offsetTop,
      height,
      dpr: window.devicePixelRatio || 1,
      layout: minimapLayout({
        lines: doc.lines,
        height,
        scrollTop: scroller.scrollTop,
        scrollHeight: scroller.scrollHeight,
        clientHeight: height,
        firstVisible: doc.lineAt(top.from).number,
        lastVisible: doc.lineAt(Math.min(doc.length, bottom.to)).number,
      }),
      textColor: getComputedStyle(view.contentDOM).color,
    };
  }

  colorOf(cls: string): string {
    if (!this.colors.has(cls)) {
      this.probe.className = `cm-minimap-probe ${cls}`;
      this.colors.set(cls, getComputedStyle(this.probe).color);
    }
    return present(this.colors.get(cls), 'colour');
  }

  /** The canvas as large as the minimap, in device pixels; a resize clears it. */
  sizeCanvas(height: number, dpr: number): void {
    if (this.canvas.width === WIDTH * dpr && this.canvas.height === height * dpr) return;
    this.canvas.width = WIDTH * dpr;
    this.canvas.height = height * dpr;
    this.canvas.style.width = `${WIDTH}px`;
    this.canvas.style.height = `${height}px`;
  }

  draw(measured: Measured): void {
    this.makeRoom(measured.shown);
    if (!measured.shown) {
      this.dom.style.display = 'none';
      this.layout = null;
      return;
    }
    this.dom.style.display = '';
    const { top, height, dpr, layout } = measured;
    this.layout = layout;
    this.dom.style.top = `${top}px`;
    this.dom.style.height = `${height}px`;
    this.sizeCanvas(height, dpr);
    const ctx = present(this.canvas.getContext('2d'), '2d context');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, WIDTH, height);
    const { state } = this.view;
    const y = (line: number): number => (line - 1) * LINE_HEIGHT - layout.offset;

    if (!this.palette) this.palette = canvasColors();
    const palette = this.palette;
    // The selections, under the text.
    ctx.fillStyle = palette.selection;
    drawSelections(ctx, state, layout, y);

    this.drawText(ctx, layout, y, measured.textColor);

    for (const m of searchMarks(state)) {
      if (m.line < layout.firstDrawn || m.line > layout.lastDrawn) continue;
      ctx.fillStyle = m.active ? palette.matchActive : palette.match;
      const x = 4 + Math.min(MAX_COLUMNS - 2, m.fromCol) * CHAR_WIDTH;
      ctx.fillRect(x, y(m.line), Math.max(2, (m.toCol - m.fromCol) * CHAR_WIDTH), LINE_HEIGHT);
    }
    // Strips beside the text: the changes of a diff on the left, the errors and warnings on the right.
    const changes = diffMarks(state).map((d) => ({ ...d, color: palette[d.kind], x: 0 }));
    const problems = diagnosticMarks(state).map((d) => ({ ...d, color: palette[d.severity], x: WIDTH - 4 }));
    for (const d of [...changes, ...problems]) {
      if (d.toLine < layout.firstDrawn || d.fromLine > layout.lastDrawn) continue;
      ctx.fillStyle = d.color;
      ctx.fillRect(d.x, y(d.fromLine), 3, Math.max(LINE_HEIGHT, (d.toLine - d.fromLine + 1) * LINE_HEIGHT));
    }

    this.slider.style.top = `${layout.sliderTop}px`;
    this.slider.style.height = `${layout.sliderHeight}px`;
  }

  /** Each line's characters as blocks, coloured by the syntax highlighting where there is one. */
  drawText(ctx: CanvasRenderingContext2D, layout: MinimapLayout, y: (line: number) => number, textColor: string): void {
    const { state } = this.view;
    const tree = syntaxTree(state);
    const doc = state.doc;
    if (layout.firstDrawn > layout.lastDrawn) return;
    for (let n = layout.firstDrawn; n <= layout.lastDrawn; n++) {
      const line = doc.line(n);
      const text = line.text.length > MAX_COLUMNS * 2 ? line.text.slice(0, MAX_COLUMNS * 2) : line.text;
      const top = y(n);
      // Plain text first, dimmed.
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = textColor;
      this.drawRuns(ctx, { text, top }, 0, text.length);
      ctx.globalAlpha = 0.85;
      // Then the tokens in their colours.
      tree.iterate({
        from: line.from,
        to: line.from + text.length,
        enter: (node) => {
          const style = getStyleTags(node);
          if (!style) return;
          const cls = highlightingFor(state, style.tags);
          if (!cls) return;
          const from = Math.max(node.from, line.from) - line.from;
          const to = Math.min(node.to, line.from + text.length) - line.from;
          if (to <= from) return;
          ctx.fillStyle = this.colorOf(cls);
          this.drawRuns(ctx, { text, top }, from, to);
        },
      });
      ctx.globalAlpha = 1;
    }
  }

  /** The non-blank characters of text[from, to) as blocks, tabs as four columns. */
  drawRuns(ctx: CanvasRenderingContext2D, { text, top }: { text: string; top: number }, from: number, to: number): void {
    let col = columnAt(text, from);
    let runStart = -1;
    for (let i = from; i <= to; i++) {
      // Past the end counts as a blank: it closes the last run.
      const code = i < to ? text.charCodeAt(i) : 32;
      const blank = isBlank(code);
      if (!blank && runStart < 0) runStart = col;
      if (blank && runStart >= 0) {
        fillRun(ctx, runStart, col, top);
        runStart = -1;
      }
      if (i < to) col = columnAfter(col, code);
      if (col > MAX_COLUMNS && runStart < 0) break;
    }
  }

  pointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !this.layout) return;
    event.preventDefault();
    const view = this.view;
    const scroller = view.scrollDOM;
    const rect = this.dom.getBoundingClientRect();
    const layout = this.layout;
    const onSlider = event.clientY - rect.top >= layout.sliderTop && event.clientY - rect.top <= layout.sliderTop + layout.sliderHeight;
    if (!onSlider) {
      // Go there: the clicked line in the middle of the editor.
      const line = view.state.doc.line(lineAtY(layout, event.clientY - rect.top, view.state.doc.lines));
      view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
    }
    // Then drag: the slider follows the pointer, the editor in proportion.
    const startY = event.clientY;
    const startScroll = scroller.scrollTop;
    const ratio = (): number => {
      const l = this.layout || layout;
      const travel = Math.max(1, Math.min(l.total, rect.height) - l.sliderHeight);
      return Math.max(0, scroller.scrollHeight - scroller.clientHeight) / travel;
    };
    this.slider.classList.add('cm-minimap-dragging');
    this.dom.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent): void => {
      if (onSlider) scroller.scrollTop = startScroll + (e.clientY - startY) * ratio();
    };
    const up = () => {
      this.slider.classList.remove('cm-minimap-dragging');
      this.dom.removeEventListener('pointermove', move);
      this.dom.removeEventListener('pointerup', up);
      this.dom.removeEventListener('pointercancel', up);
    };
    this.dom.addEventListener('pointermove', move);
    this.dom.addEventListener('pointerup', up);
    this.dom.addEventListener('pointercancel', up);
  }

  destroy(): void {
    this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
    this.makeRoom(false);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener(THEME_EVENT, this.onTheme);
    this.dom.remove();
  }
}

const minimapPlugin = ViewPlugin.fromClass(MinimapView);

/** The minimap of an editor. */
function minimap(): Extension[] {
  return [minimapPlugin, minimapTheme];
}

export { minimap, MinimapView, minimapLayout, lineAtY, searchMarks, diffMarks, diagnosticMarks, WIDTH as MINIMAP_WIDTH, MIN_EDITOR_WIDTH };
