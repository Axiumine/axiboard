// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictated words in a field of the page: where its cursor is, as if they were
// typed, on one line. Never in a password, nor in a field that takes no text.
import { asOneLine } from '../../../common/one-line';

const TEXT_INPUTS = new Set(['text', 'search', 'url', 'email', 'tel']);
const NO_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

// By their names, not their classes: the detached sidebar's window has classes of its own.
const isInput = (el: Element): el is HTMLInputElement => el.tagName === 'INPUT';
const isArea = (el: Element): el is HTMLTextAreaElement => el.tagName === 'TEXTAREA';
const isEditor = (el: Element): boolean => el.closest('[contenteditable]')?.getAttribute('contenteditable') === 'true';

/** Something the user fills in, whether words can go in it or not. */
export function isField(el: Element): boolean {
  return isInput(el) ? !NO_TEXT_INPUTS.has(el.type) : isArea(el) || isEditor(el) || el.tagName === 'SELECT';
}

export function takesWords(el: Element): boolean {
  if (isInput(el) || isArea(el)) return (isArea(el) || TEXT_INPUTS.has(el.type)) && !el.readOnly && !el.matches(':disabled');
  return isEditor(el);
}

// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one space at the end, with nothing repeated
const spaced = (before: string, text: string): string => (before === '' || /\s$/.test(before) ? text : ` ${text}`);

/** What is before the cursor in an editor, as far as its own piece of text says. */
function beforeCursor(editor: Element): string {
  const selection = editor.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return '';
  const { startContainer, startOffset } = selection.getRangeAt(0);
  return startContainer.nodeType === Node.TEXT_NODE ? String(startContainer.textContent).slice(0, startOffset) : '';
}

/** As the keyboard does it, so that undo takes it back; false when the cursor is somewhere else. */
function type(field: Element, text: string): boolean {
  const { ownerDocument: page } = field;
  // noinspection JSDeprecatedSymbols
  // eslint-disable-next-line @typescript-eslint/no-deprecated, sonarjs/deprecation -- the one way to type in a field, or an editor, that its undo knows of
  return page.activeElement === field && page.execCommand('insertText', false, text);
}

/** False when the words could not go there: the caller still has them. */
export function writeInField(field: Element, said: string): boolean {
  if (!field.isConnected || !takesWords(field)) return false;
  const words = asOneLine(said);
  if (words === '') return true;
  if (!isInput(field) && !isArea(field)) return type(field, spaced(beforeCursor(field), words));
  const { value, selectionStart, selectionEnd } = field;
  // An email has a cursor, but does not say where.
  const start = selectionStart ?? value.length;
  const end = selectionEnd ?? value.length;
  const text = spaced(value.slice(0, start), words);
  if (type(field, text)) return true;
  if (selectionStart === null) field.value = `${value}${text}`;
  else field.setRangeText(text, start, end, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
