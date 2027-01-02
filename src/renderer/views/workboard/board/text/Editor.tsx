// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Editor.tsx — the words of an element written in place: TipTap with the board's schema, mounted where they are drawn. What
// is typed goes to session/writing.ts, which keeps it whatever happens to the element.
import { Editor as TipTap } from '@tiptap/core';
import { useEffect, useRef, type KeyboardEvent, type ReactElement } from 'react';
import { EMPTY } from '../../../../../../shared/src/workboard/rich';
import type { BoardElement, Rich } from '../../../../../../shared/src/workboard/types';
import { useKit, type Kit } from '../kit';
import { endWriting, typed } from '../session/writing';
import { fromDoc, toDoc } from './convert';
import { extensions } from './schema';

function richOf(element: BoardElement | undefined): Rich {
  if (element?.kind === 'sticky' || element?.kind === 'text' || element?.kind === 'shape') return element.props.text ?? EMPTY;
  return EMPTY;
}

/** The width and the height that the words take, for a box that follows them. */
const roomOf = (node: HTMLElement): { width: number; height: number } => ({ width: node.scrollWidth, height: node.scrollHeight });

/** Ticks or clears the box at the start of a paragraph when it is pressed. */
function tick(editor: TipTap, event: MouseEvent): boolean {
  const line = event.target instanceof Element ? event.target.closest('p[data-kind="task"]') : null;
  if (!line) return false;
  const box = line.getBoundingClientRect();
  const scale = box.width / Math.max(1, (line as HTMLElement).offsetWidth);
  if (event.clientX - box.left > 18 * scale) return false;
  const at = editor.view.posAtDOM(line, 0);
  const done = line.getAttribute('data-done') !== 'true';
  editor.chain().setTextSelection(at).updateAttributes('paragraph', { done }).run();
  event.preventDefault();
  return true;
}

function open(kit: Kit, id: string, host: HTMLElement): TipTap {
  const done = (): void => {
    endWriting(kit);
    kit.focus();
  };
  const draft = kit.ui.getState().editing?.id === id ? richOf(kit.store.doc.get(id)) : EMPTY;
  const editor: TipTap = new TipTap({
    element: host,
    extensions: extensions(done),
    content: toDoc(draft),
    injectCSS: false,
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: { class: 'wb-rich', 'aria-label': 'Text', 'aria-multiline': 'true', role: 'textbox' },
      handleDOMEvents: { mousedown: (_view, event) => tick(editor, event) },
    },
    onUpdate: () => typed(kit, { text: fromDoc(editor.getJSON()) }, roomOf(editor.view.dom)),
    onBlur: ({ event }) => {
      // The bar over the board keeps the writing: its buttons style what is chosen.
      const next = event.relatedTarget;
      if (!(next instanceof Element && next.closest('.wb-keeps-writing'))) endWriting(kit);
    },
  });
  return editor;
}

export function Editor({ id }: Readonly<{ id: string }>): ReactElement {
  const kit = useKit();
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return undefined;
    const editor = open(kit, id, host.current);
    // The node is placed after React draws: the caret goes in on the next frame.
    const frame = requestAnimationFrame(() => editor.commands.focus('end'));
    return () => {
      cancelAnimationFrame(frame);
      editor.destroy();
    };
  }, [kit, id]);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    endWriting(kit);
    kit.focus();
  };
  return <div ref={host} className="wb-editor" onKeyDown={onKeyDown} />;
}
