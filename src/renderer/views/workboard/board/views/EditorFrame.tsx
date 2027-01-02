// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// EditorFrame.tsx — the app's editor of a widget's file on the board: over the widget, at full size whatever the zoom, or
// beside the board behind a splitter. One at a time. It is saved when it is closed, when the widget goes out of sight and
// when the board goes away.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement, type RefObject } from 'react';
import { touches } from '../../../../../../shared/src/workboard/geometry';
import type { ElementWith } from '../../../../../../shared/src/workboard/types';
import { readWidget } from '../../../../../../shared/src/workboard/widgets/registry';
import type { MarkdownSaved } from '../../../../../../shared/src/workboard/widgets/requests';
import type { EditorOptions, OpenTarget, Saved } from '../../host';
import { Button } from '../../ui/Button';
import { targetOf } from '../../widgets/reading';
import { WIDGET_VIEWS } from '../../widgets/registry';
import { openWidget } from '../commands/open';
import { useKit, useUi, type Kit } from '../kit';

const WIDTH_KEY = 'workboard-beside-width';
const NARROWEST = 300;

interface Opened {
  id: string;
  target: OpenTarget;
  save: EditorOptions['save'];
}

/** Writes the text over the version read, by the widget's own action. */
function saver(kit: Kit, widget: string, data: Readonly<Record<string, unknown>>): NonNullable<EditorOptions['save']> {
  return async (content, version): Promise<Saved> => {
    const answer = await kit.host.widget(kit.projectId, { widget, do: 'act', data, action: { text: content, version } });
    if (!answer.ok) return { ok: false, error: answer.error };
    const saved = answer.value as MarkdownSaved;
    return 'saved' in saved ? { ok: true, version: saved.version } : { ok: false, code: 'CHANGED' };
  };
}

function useOpened(): Opened | null {
  const kit = useKit();
  const id = useUi((state) => state.editor?.id);
  const element = id === undefined ? undefined : kit.store.doc.get(id);
  return element?.kind === 'widget' ? openedOf(kit, element) : null;
}

function openedOf(kit: Kit, element: ElementWith<'widget'>): Opened | null {
  const known = readWidget(element.props);
  const target = known ? targetOf(known.data) : null;
  if (!known || !target) return null;
  const { saves } = WIDGET_VIEWS[known.def.id];
  return { id: element.id, target, save: saves && !element.lock ? saver(kit, known.def.id, known.data) : undefined };
}

const close = (kit: Kit): void => {
  kit.ui.setState({ editor: null });
  kit.focus();
};

function Slot({ opened }: Readonly<{ opened: Opened }>): ReactElement {
  const kit = useKit();
  const node = useRef<HTMLDivElement>(null);
  const latest = useRef(opened);
  latest.current = opened;
  const file = `${opened.target.root ?? ''}\n${opened.target.path}`;
  useEffect(() => {
    if (!node.current) return undefined;
    const { id, target, save } = latest.current;
    const editor = kit.host.edit(node.current, kit.projectId, target, {
      ...(save && { save }),
      onClose: () => close(kit),
      onPopOut: () => {
        const element = kit.store.doc.get(id);
        if (element) openWidget(kit, element, 'window');
      },
    });
    return () => void editor.close();
  }, [kit, file]);
  return <div ref={node} className="wb-editor-slot" />;
}

function onKeyDown(kit: Kit, event: KeyboardEvent): void {
  // What is typed in the editor is none of the board's.
  event.stopPropagation();
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  event.preventDefault();
  close(kit);
}

/** Over the widget, as large as an editor needs; it follows the view, and closes when its widget leaves it. */
function usePlaced(kit: Kit, id: string, node: RefObject<HTMLDivElement | null>): void {
  const place = (): void => {
    const box = kit.store.doc.boxOf(id);
    const frame = node.current;
    if (!box || !frame) return;
    if (!touches(kit.engine.seen(), box)) {
      kit.ui.setState({ editor: null });
      return;
    }
    const [x, y, w, h] = kit.engine.onScreen(box);
    const { width, height } = kit.engine.size;
    const wide = Math.min(width - 24, Math.max(520, w));
    const tall = Math.min(height - 80, Math.max(420, h));
    Object.assign(frame.style, { width: `${wide}px`, height: `${tall}px`, left: `${Math.max(12, Math.min(width - wide - 12, x + w / 2 - wide / 2))}px`, top: `${Math.max(56, Math.min(height - tall - 12, y))}px` });
  };
  useLayoutEffect(place);
  useEffect(() => kit.engine.moved.on(place));
}

function Here({ opened }: Readonly<{ opened: Opened }>): ReactElement {
  const kit = useKit();
  const node = useRef<HTMLDivElement>(null);
  usePlaced(kit, opened.id, node);
  return (
    <div ref={node} className="wb-editor-frame" role="dialog" aria-label={opened.target.path} onKeyDown={(event) => onKeyDown(kit, event)}>
      <header>
        <button type="button" className="wb-text-button" onClick={() => kit.ui.setState({ editor: { id: opened.id, where: 'beside' } })}>
          Open beside
        </button>
        <Button icon="close" label="Close the editor" size={14} onClick={() => close(kit)} />
      </header>
      <Slot opened={opened} />
    </div>
  );
}

export function EditorHere(): ReactElement | null {
  const where = useUi((state) => state.editor?.where);
  const opened = useOpened();
  return where === 'here' && opened ? <Here key={opened.id} opened={opened} /> : null;
}

/** The width of the panel, by dragging its left edge. */
function useSplit(): { width: number; onDown: (event: PointerEvent<HTMLDivElement>) => void; onMove: (event: PointerEvent<HTMLDivElement>) => void } {
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || 460);
  const from = useRef<[number, number]>([0, 0]);
  return {
    width,
    onDown: (event) => {
      from.current = [event.clientX, width];
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onMove: (event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const next = Math.max(NARROWEST, Math.min(window.innerWidth * 0.7, from.current[1] + from.current[0] - event.clientX));
      setWidth(next);
      localStorage.setItem(WIDTH_KEY, String(Math.round(next)));
    },
  };
}

function Beside({ opened }: Readonly<{ opened: Opened }>): ReactElement {
  const kit = useKit();
  const split = useSplit();
  return (
    <>
      <div className="wb-splitter" role="separator" aria-orientation="vertical" aria-label="Width of the panel" onPointerDown={split.onDown} onPointerMove={split.onMove} />
      <aside className="wb-editor-beside" style={{ width: split.width }} aria-label={opened.target.path} onKeyDown={(event) => onKeyDown(kit, event)}>
        <header>
          {opened.save ? (
            <button type="button" className="wb-text-button" onClick={() => kit.ui.setState({ editor: { id: opened.id, where: 'here' } })}>
              Write on the board
            </button>
          ) : null}
          <Button icon="close" label="Close the panel" size={14} onClick={() => close(kit)} />
        </header>
        <Slot opened={opened} />
      </aside>
    </>
  );
}

export function EditorBeside(): ReactElement | null {
  const opened = useOpened();
  const where = useUi((state) => state.editor?.where);
  return where === 'beside' && opened ? <Beside key={opened.id} opened={opened} /> : null;
}
