// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages one under the other, fitted to the width times the zoom, and their thumbnails.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { seenSize } from './geometry';
import { PageImage } from './PageImage';
import { PageView } from './PageView';
import type { PdfState, Store } from './state';

const MARGIN = 32;
const THUMBNAIL = 96;

function useWidth(element: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? 0));
    if (element.current) observer.observe(element.current);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

/** Brings a page into sight. */
function useShow(scroll: React.RefObject<HTMLElement | null>): (pageObject: number) => void {
  return useCallback((pageObject: number) => scroll.current?.querySelector(`[data-page="${pageObject}"]`)?.scrollIntoView({ block: 'nearest' }), [scroll]);
}

/** The page at the top of what is seen is the current one. */
function follow(store: Store, scroll: HTMLElement): void {
  const top = scroll.getBoundingClientRect().top + scroll.clientHeight / 3;
  const pages = [...scroll.querySelectorAll('.pdf-page')];
  const at = pages.findIndex((page) => page.getBoundingClientRect().bottom > top);
  if (at >= 0 && at !== store.get().current) store.set({ current: at });
}

export function Pages({ store, state }: Readonly<{ store: Store; state: PdfState }>): ReactElement {
  const scroll = useRef<HTMLDivElement>(null);
  const width = useWidth(scroll);
  const show = useShow(scroll);
  const widest = Math.max(1, ...state.pages.map((page) => seenSize(page.size, page.rotation).width));
  const scale = (Math.max(0, width - MARGIN) / widest) * state.zoom;
  const found = state.find?.matches[state.find.at]?.page.objectNumber;
  useEffect(() => {
    if (found !== undefined) show(found);
  }, [found, state.find?.at, show]);
  // A new document read in place of the last keeps the page that was seen.
  useEffect(() => {
    const page = store.get().pages[store.get().current];
    if (page && width) show(page.ref.objectNumber);
  }, [store, state.handle, width > 0, show]); // eslint-disable-line react-hooks/exhaustive-deps -- once per document, when its width is known
  return (
    <div className="pdf-scroll" ref={scroll} tabIndex={0} aria-label="Pages of the document" onScroll={(event) => follow(store, event.currentTarget)}>
      {scale > 0 ? state.pages.map((page) => <PageView key={page.ref.objectNumber} store={store} state={state} page={page} scale={scale} onGo={show} />) : null}
    </div>
  );
}

export function Thumbnails({ store, state }: Readonly<{ store: Store; state: PdfState }>): ReactElement {
  const go = (index: number, pageObject: number): void => {
    store.set({ current: index });
    document.querySelector(`.pdf-page[data-page="${pageObject}"]`)?.scrollIntoView({ block: 'start' });
  };
  return (
    <ol className="pdf-thumbnails" aria-label="Pages">
      {state.pages.map((page, index) => {
        const seen = seenSize(page.size, page.rotation);
        const scale = THUMBNAIL / seen.width;
        return (
          <li key={page.ref.objectNumber} className={index === state.current ? 'on' : undefined}>
            <button type="button" aria-label={`Page ${index + 1}`} aria-current={index === state.current} onClick={() => go(index, page.ref.objectNumber)}>
              <div className="pdf-page" style={{ width: THUMBNAIL, height: seen.height * scale }}>
                <div className="pdf-sheet" style={{ width: page.size.width * scale, height: page.size.height * scale, transform: `translate(-50%, -50%) rotate(${page.rotation}deg)` }}>
                  {state.handle ? <PageImage handle={state.handle} page={page} width={page.size.width * scale} version={state.versions[page.ref.objectNumber] ?? 0} /> : null}
                </div>
              </div>
              <span>{index + 1}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
