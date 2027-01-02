// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// schema.ts — the editor's schema: one paragraph that is plain, a bullet, a number or a box to tick, at a level, and the
// marks of the board. No lists inside lists: a level may jump.
import { Extension, type Editor } from '@tiptap/core';
import Bold from '@tiptap/extension-bold';
import Code from '@tiptap/extension-code';
import Document from '@tiptap/extension-document';
import Highlight from '@tiptap/extension-highlight';
import Italic from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import Paragraph from '@tiptap/extension-paragraph';
import Strike from '@tiptap/extension-strike';
import Text from '@tiptap/extension-text';
import { Color, FontSize, TextStyle } from '@tiptap/extension-text-style';
import Underline from '@tiptap/extension-underline';
import { UndoRedo } from '@tiptap/extensions';
import { DEEPEST } from '../../../../../../shared/src/workboard/rich';

interface Attrs {
  kind: string;
  level: number;
}
const current = (editor: Editor): Attrs => editor.state.selection.$from.parent.attrs as Attrs;

/** One level out, then a plain paragraph. */
function lift(editor: Editor): boolean {
  const { level } = current(editor);
  return editor.commands.updateAttributes('paragraph', level > 0 ? { level: level - 1 } : { kind: 'p', done: false });
}

function indent(editor: Editor, by: number): boolean {
  const { kind, level } = current(editor);
  if (kind !== 'p') editor.commands.updateAttributes('paragraph', { level: Math.max(0, Math.min(DEEPEST, level + by)) });
  return true;
}

const SIGNS: Readonly<Record<string, string>> = { '-': 'ul', '*': 'ul', '1.': 'ol', '[]': 'task', '[ ]': 'task' };

/** A space after the sign of a list at the start of a plain paragraph makes it one. */
function startList(editor: Editor): boolean {
  const { $from, empty } = editor.state.selection;
  const typed = $from.parent.textBetween(0, $from.parentOffset);
  const kind = SIGNS[typed];
  if (!empty || !kind || current(editor).kind !== 'p') return false;
  return editor.chain().deleteRange({ from: $from.start(), to: $from.pos }).updateAttributes('paragraph', { kind }).run();
}

const data = (name: string, attribute: string, fallback: string | null) => ({
  default: fallback,
  parseHTML: (node: HTMLElement) => node.getAttribute(attribute) ?? fallback,
  renderHTML: (attrs: Record<string, unknown>) => {
    const value = attrs[name];
    return typeof value === 'string' || typeof value === 'number' ? { [attribute]: String(value) } : {};
  },
});

const Flat = Paragraph.extend({
  addAttributes() {
    return {
      kind: data('kind', 'data-kind', 'p'),
      level: { ...data('level', 'data-level', '0'), default: 0, parseHTML: (node: HTMLElement) => Number(node.getAttribute('data-level') ?? 0) },
      align: { ...data('align', 'data-align', null), renderHTML: ({ align }: Record<string, unknown>) => (typeof align === 'string' ? { 'data-align': align, style: `text-align:${align}` } : {}) },
      done: { default: false, parseHTML: (node: HTMLElement) => node.getAttribute('data-done') === 'true', renderHTML: ({ done }: Record<string, unknown>) => (done === true ? { 'data-done': 'true' } : {}) },
    };
  },
  addKeyboardShortcuts() {
    const { editor } = this;
    const split = () => editor.chain().splitBlock({ keepMarks: true }).updateAttributes('paragraph', { done: false }).run();
    return {
      Enter: () => (editor.state.selection.$from.parent.content.size === 0 && current(editor).kind !== 'p' ? lift(editor) : split()),
      'Shift-Enter': split,
      Backspace: () => (editor.state.selection.empty && editor.state.selection.$from.parentOffset === 0 && current(editor).kind !== 'p' ? lift(editor) : false),
      Space: () => startList(editor),
      Tab: () => indent(editor, 1),
      'Shift-Tab': () => indent(editor, -1),
    };
  },
});

/** Mod+Enter ends the writing; Escape is the view's (Editor.tsx). */
const ending = (done: () => void) =>
  Extension.create({
    name: 'ending',
    priority: 1000,
    addKeyboardShortcuts: () => ({
      'Mod-Enter': () => {
        done();
        return true;
      },
    }),
  });

export const extensions = (done: () => void) => [
  Document,
  Text,
  Flat,
  Bold,
  Italic,
  Underline,
  Strike,
  // TipTap's code mark keeps every other out by default: bold code would be lost.
  Code.extend({ excludes: '' }),
  Link.configure({ openOnClick: false, autolink: false, linkOnPaste: false }),
  TextStyle,
  Color,
  FontSize,
  Highlight.configure({ multicolor: true }),
  UndoRedo,
  ending(done),
];
