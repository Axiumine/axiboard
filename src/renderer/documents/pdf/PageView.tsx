// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One page: its picture, what lies over it, and the frame that turns both.
import { useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Annotation, PageLayout } from '@embedpdf/engine';
import { post } from '../page/channel';
import { freeText } from './edits';
import { Fields } from './Fields';
import { pagePoint, percent, seenSize } from './geometry';
import type { Point } from './geometry';
import { PageImage } from './PageImage';
import { startDrag } from './pointer';
import type { Drag } from './pointer';
import type { PdfState, Store } from './state';

const TYPED = { width: 200, height: 40 };

interface PageProps {
  store: Store;
  state: PdfState;
  page: PageLayout;
  /** CSS pixels per point of the page. */
  scale: number;
  onGo: (pageObject: number) => void;
}

const onThis = (page: PageLayout, ref: { kind: string; objectNumber?: number }): boolean => ref.objectNumber === page.ref.objectNumber;

/** A link goes to a page here, or is told to the app; what would run or launch something does nothing. */
function followLink(target: Extract<Annotation, { subtype: 'link' }>['target'], onGo: PageProps['onGo']): void {
  if (target?.kind === 'uri') post({ type: 'doc:link', url: target.uri });
  else if (target?.kind === 'goto' && 'destination' in target) onGo((target.destination as { page: { objectNumber: number } }).page.objectNumber);
}

/** A link or a comment under the pointer: clicked when no tool is held. */
function Hit({ annotation, page, store, onGo }: Readonly<{ annotation: Annotation; page: PageLayout; store: Store; onGo: PageProps['onGo'] }>): ReactElement | null {
  if (annotation.subtype === 'widget' || annotation.subtype === 'popup') return null;
  const follow = (): void => {
    if (annotation.subtype === 'link') followLink(annotation.target, onGo);
    else store.set({ comments: true, writing: annotation.ref.kind === 'objectNumber' ? annotation.ref.objectNumber : null });
  };
  return (
    <button
      type="button"
      className={annotation.subtype === 'link' ? 'pdf-hit pdf-link' : 'pdf-hit'}
      style={percent(annotation.rect, page.size)}
      title={annotation.contents ?? undefined}
      aria-label={annotation.subtype === 'link' ? 'Link' : `Comment: ${annotation.contents ?? annotation.subtype}`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={follow}
    />
  );
}

function Marks({ page, state }: Readonly<{ page: PageLayout; state: PdfState }>): ReactElement {
  const { find, selection } = state;
  const found = (find?.matches ?? []).flatMap((match, at) => (onThis(page, match.page) ? match.segments.map((segment) => ({ segment, on: at === find?.at })) : []));
  const selected = selection && onThis(page, selection.page) ? selection.segments : [];
  return (
    <>
      {found.map(({ segment, on }, index) => (
        <div key={`f${index}`} className={on ? 'pdf-found on' : 'pdf-found'} style={percent(segment.rect, page.size)} />
      ))}
      {selected.map((segment, index) => (
        <div key={`s${index}`} className="pdf-selected" style={percent(segment.rect, page.size)} />
      ))}
    </>
  );
}

function Typing({ at, page, scale, onDone }: Readonly<{ at: Point; page: PageLayout; scale: number; onDone: (text: string) => void }>): ReactElement {
  return <textarea className="pdf-typing" aria-label="Text to add to the page" autoFocus style={{ ...percent({ ...at, ...TYPED }, page.size), fontSize: 12 * scale }} onPointerDown={(event) => event.stopPropagation()} onBlur={(event) => onDone(event.target.value.trim())} />;
}

function usePointer({ store, page, scale }: PageProps, onTyping: (at: Point) => void, onStroke: (points: Point[]) => void) {
  const drag = useRef<Drag | null>(null);
  const down = useRef(false);
  const where = (event: React.PointerEvent<HTMLElement>): Point => pagePoint({ x: event.clientX, y: event.clientY }, event.currentTarget.getBoundingClientRect(), { size: page.size, rotation: page.rotation, scale });
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>): void => {
      const tool = store.get().tool;
      // A finger scrolls, unless a tool is held.
      if (event.button !== 0 || (event.pointerType === 'touch' && tool === 'select')) return;
      // The keys stay with the page (copy, delete), and a text box being typed is left.
      event.currentTarget.setPointerCapture(event.pointerId);
      down.current = true;
      void startDrag(store, page, where(event), { stroke: onStroke, typing: onTyping }).then((started) => {
        if (down.current) drag.current = started;
        else started?.end();
      });
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>): void => drag.current?.move(where(event)),
    onPointerUp: (): void => {
      down.current = false;
      drag.current?.end();
      drag.current = null;
    },
  };
}

export function PageView(props: Readonly<PageProps>): ReactElement {
  const { store, state, page, scale, onGo } = props;
  const [typing, setTyping] = useState<Point | null>(null);
  const [stroke, setStroke] = useState<Point[]>([]);
  const pointer = usePointer(props, setTyping, setStroke);
  const seen = seenSize(page.size, page.rotation);
  const size = { width: page.size.width * scale, height: page.size.height * scale };
  const written = (text: string): void => {
    if (typing && text) void freeText(store, page.ref, { ...typing, ...TYPED }, text);
    setTyping(null);
  };
  return (
    <div className="pdf-page" data-page={page.ref.objectNumber} style={{ width: seen.width * scale, height: seen.height * scale }}>
      <div className={`pdf-sheet tool-${state.tool}`} style={{ ...size, transform: `translate(-50%, -50%) rotate(${page.rotation}deg)` }}>
        {state.handle ? <PageImage handle={state.handle} page={page} width={size.width} version={state.versions[page.ref.objectNumber] ?? 0} /> : null}
        <div className="pdf-surface" {...pointer} />
        <Marks page={page} state={state} />
        {stroke.length ? (
          <svg className="pdf-stroke" viewBox={`0 0 ${page.size.width} ${page.size.height}`}>
            <polyline points={stroke.map((point) => `${point.x},${point.y}`).join(' ')} />
          </svg>
        ) : null}
        {state.tool === 'select' ? state.annotations.filter((annotation) => onThis(page, annotation.page)).map((annotation, index) => <Hit key={index} annotation={annotation} page={page} store={store} onGo={onGo} />) : null}
        {state.forms ? <Fields store={store} page={page} forms={state.forms} allowed={state.rights.fill} /> : null}
        {typing ? <Typing at={typing} page={page} scale={scale} onDone={written} /> : null}
      </div>
    </div>
  );
}
