// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Search, Trace, Impact, Query, ADR, Coverage and Compare views of the Node Knowledge
// tab share (legacy project-knowledge-explore.js and -analysis.js): a symbol's row, an option
// that carries its `selected` attribute, and the two ways the legacy views drew again.
//
// A legacy view drew again by writing its innerHTML afresh (renderKnowledgeX(project, view,
// folder, body)): what was typed in it was lost, and the focus too, unless it was read before.
// useFullRedraw gives that to a React view: its page is keyed by the count it returns, so
// drawing again mounts the page from the data, as a new innerHTML did. A smaller redraw (the
// results box, the symbol panel, the node bar) is a state of the component that owns it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode, RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { KnowledgeSymbol } from '../../../../shared/src/knowledge-model';
import { textIfAny } from '../../../common/unknown-values';

/** The kinds of symbol the Search view filters by (legacy KN_LABELS). */
export const KN_LABELS = ['', 'Function', 'Method', 'Class', 'Interface', 'Type', 'Struct', 'Enum', 'Route', 'Variable', 'Constant', 'Module', 'File'];

/** An error answer as the text the legacy views wrote (escapeHtml of whatever it was). */
export function knErrorText(error: unknown): string {
  return textIfAny(error);
}

/**
 * An option that carries the `selected` attribute when it is the one chosen, as the legacy
 * markup did (components.tsx's KnOption), with the title some of them have.
 */
export function KnOpt({ value, label, selected, title }: Readonly<{ value: string; label: string; selected: boolean; title?: string | undefined }>) {
  return (
    <option
      value={value}
      title={title}
      ref={(el) => {
        if (el) {
          if (selected) el.setAttribute('selected', '');
          else el.removeAttribute('selected');
        }
      }}
    >
      {label}
    </option>
  );
}

/** Where a symbol is: its file, and its first line when that is known. */
function symbolPlace(item: KnowledgeSymbol): string {
  if (!item.file) return '';
  const line = item.start ? `:${item.start}` : '';
  return `${item.file}${line}`;
}

/** A symbol as a row of a result list (legacy knSymbolRowHtml). */
export function KnSymbolRow({ item, id, extra, onClick }: Readonly<{ item: KnowledgeSymbol; id: number | string; extra?: ReactNode; onClick?: (e: MouseEvent<HTMLButtonElement>) => void }>) {
  const where = symbolPlace(item);
  return (
    <button type="button" className="kn-result" data-kn-result={id} title={item.qn} onClick={onClick}>
      <span className="kn-result-name">{item.name || item.qn}</span>
      {item.label ? <span className="kn-label">{item.label}</span> : null}
      {extra}
      <span className="kn-result-where">{where}</span>
    </button>
  );
}

/**
 * The count a page is keyed by, and what draws it again (legacy: calling renderKnowledgeX
 * once more). `sync` draws before returning, for a caller that reads the new page next
 * (only from an event handler: React does not flush inside an effect).
 */
export function useFullRedraw(): [number, (sync?: boolean) => void] {
  const [gen, setGen] = useState(0);
  const redraw = useCallback((sync = false) => {
    if (sync)
      flushSync(() => {
        setGen((g) => g + 1);
      });
    else setGen((g) => g + 1);
  }, []);
  return [gen, redraw];
}

/** A redraw of one part of a page (legacy: the paint() of the results box, knRenderSymbol...). */
export function useRepaint(): () => void {
  const [, setTick] = useState(0);
  return useCallback(() => {
    setTick((t) => t + 1);
  }, []);
}

/** True while the component is on the page (legacy: box.isConnected). */
export function useAlive(): RefObject<boolean> {
  const alive = useRef(false);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

/**
 * Run `fn` once after the first draw of the page, whatever StrictMode does to effects. It runs
 * once the whole tab is on the page (a layout effect would run before the tab's #kn-view, the
 * view's hostRef, is set).
 */
export function useOnceAfterDraw(fn: () => void): void {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    fn();
    // The page is mounted afresh at each draw: its first draw is the only one, and `done` keeps a later `fn` out.
  }, [fn]);
}

/**
 * Run `make` once the whole tab is on the page, as useOnceAfterDraw (once, whatever StrictMode does to effects),
 * and what it returns when the page goes: a view of the editor made there is destroyed, which lets go of its
 * listeners on window. The page that React mounts again at once (development) stays as it was made.
 */
export function useWhileDrawn(make: () => (() => void) | undefined): void {
  const latest = useRef(make);
  useLayoutEffect(() => {
    latest.current = make;
  });
  const made = useRef<{ stop: (() => void) | undefined; drawn: boolean } | null>(null);
  useEffect(() => {
    made.current ??= { stop: latest.current(), drawn: true };
    const own = made.current;
    own.drawn = true;
    return () => {
      own.drawn = false;
      queueMicrotask(() => {
        if (!own.drawn) own.stop?.();
      });
    };
  }, []);
}

/** The element a view is drawn in, if it is still on the page (legacy: `view.isConnected`). */
export function viewConnected(hostRef: RefObject<HTMLDivElement | null>): boolean {
  return !!hostRef.current?.isConnected;
}

/** Look for a field of the view by its data-kn-field (legacy: field(name)). It is read as an input: a select has its `value` too. */
export function knField(hostRef: RefObject<HTMLDivElement | null>, name: string): HTMLInputElement | null {
  return hostRef.current?.querySelector<HTMLInputElement>(`[data-kn-field="${name}"]`) ?? null;
}
