// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the find bar's tests share: an editor with the find support, and the ways to type and press keys in the bar.
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { findKeymap, findSupport, frameKeys } from '../../src/renderer/editor/find';

const views: EditorView[] = [];

/** After each test: the editors closed and the page empty. */
export function closeEditors(): void {
  for (const view of views.splice(0)) view.destroy();
  document.body.innerHTML = '';
}

export interface OpenOptions {
  readOnly?: boolean;
  extensions?: Extension[];
  selection?: { anchor: number; head?: number };
}

/** An editor in its own element, with the find support, its keys, and the keys of its frame. */
export function openEditor(doc: string, { readOnly = false, extensions = [], selection }: OpenOptions = {}): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      ...(selection ? { selection } : {}),
      extensions: [findSupport, findKeymap(), frameKeys, EditorState.allowMultipleSelections.of(true), EditorView.editable.of(!readOnly), EditorState.readOnly.of(readOnly), ...extensions],
    }),
    parent: host,
  });
  views.push(view);
  return view;
}

/** The bar's element of `parent` (the element that holds an editor), by a selector. */
export function part(parent: ParentNode, selector: string): HTMLElement {
  const found = parent.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

/** A text area of the bar, by a selector. */
export function areaOf(parent: ParentNode, selector: string): HTMLTextAreaElement {
  const found = part(parent, selector);
  if (!(found instanceof HTMLTextAreaElement)) throw new Error(`${selector} is not a text area`);
  return found;
}

/** A one-line field of the bar, by a selector. */
export function inputOf(parent: ParentNode, selector: string): HTMLInputElement {
  const found = part(parent, selector);
  if (!(found instanceof HTMLInputElement)) throw new Error(`${selector} is not a field`);
  return found;
}

/** Type `text` in a field of the bar, as the user does. */
export function type(field: HTMLTextAreaElement | HTMLInputElement, text: string): void {
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Press a key on `target`; the event, to see whether it was taken. */
export function press(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

/** The text of the bar's count. */
export const count = (bar: ParentNode): string => part(bar, '.terminal-search-count').textContent;
