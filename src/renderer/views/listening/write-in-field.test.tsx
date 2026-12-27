// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is dictated goes where the cursor is, as if typed, and never in a password or where nothing can be written.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setHtml } from '../../../../testing/dom-query';
import { instance, must } from '../../../../testing/must';
import { isField, takesWords, writeInField } from './write-in-field';

/** jsdom has no execCommand: what the page would type, or null when the browser refuses. */
const typed = vi.fn<(command: string, ui: boolean, text: string) => boolean>();
beforeEach(() => {
  typed.mockReset().mockReturnValue(false);
  Object.defineProperty(document, 'execCommand', { value: typed, configurable: true });
});
afterEach(() => {
  document.body.innerHTML = '';
});

function draw(html: string): HTMLElement {
  setHtml(document.body, html);
  return instance(document.body.firstElementChild, HTMLElement);
}
const area = (value: string, at = value.length, to = at): HTMLTextAreaElement => {
  const field = instance(draw('<textarea></textarea>'), HTMLTextAreaElement);
  field.value = value;
  field.setSelectionRange(at, to);
  return field;
};

test('it is typed where the cursor is, with a space after a word, so that undo takes it back', () => {
  typed.mockReturnValue(true);
  const field = area('Correggi il');
  field.focus();
  expect(writeInField(field, 'test  \n di login')).toBe(true);
  expect(typed).toHaveBeenCalledExactlyOnceWith('insertText', false, ' test di login');
  field.setSelectionRange(0, 0);
  writeInField(field, 'Poi');
  expect(typed).toHaveBeenLastCalledWith('insertText', false, 'Poi');
});

test('a field the user left is still written in, at its cursor, and the page is told', () => {
  const field = area('uno tre', 4);
  const told = vi.fn();
  field.addEventListener('input', told);
  expect(writeInField(field, 'due ')).toBe(true);
  expect([field.value, field.selectionStart]).toEqual(['uno duetre', 7]);
  expect(told).toHaveBeenCalledOnce();
  expect(typed).not.toHaveBeenCalled();
});

test('what is selected gives its place, and a field with no cursor gets the words at its end', () => {
  const field = area('uno due', 0, 3);
  writeInField(field, 'tre');
  expect(field.value).toBe('tre due');
  const mail = instance(draw('<input type="email" value="a@b.it">'), HTMLInputElement);
  writeInField(mail, 'c');
  expect(mail.value).toBe('a@b.it c');
});

test('silence writes nothing', () => {
  const field = area('uno');
  expect(writeInField(field, ' \n ')).toBe(true);
  expect(field.value).toBe('uno');
});

test('never in a password, nor where nothing can be written, even when it became so meanwhile', () => {
  for (const html of ['<input type="password">', '<input type="checkbox">', '<input readonly>', '<input disabled>', '<textarea readonly></textarea>', '<fieldset disabled><textarea></textarea></fieldset>', '<div contenteditable="false"></div>', '<button></button>']) {
    const drawn = draw(html);
    const field = drawn.querySelector('textarea') ?? drawn;
    expect([html, takesWords(field), writeInField(field, 'segreto')]).toEqual([html, false, false]);
    expect('value' in field ? field.value : '').not.toContain('segreto');
  }
  const field = area('uno');
  field.remove();
  expect(writeInField(field, 'due')).toBe(false);
});

test('what is a field, writable or not, is known from what is none', () => {
  const of = (html: string): boolean => isField(draw(html));
  expect(['<input type="password">', '<textarea readonly></textarea>', '<div contenteditable="true"></div>', '<select></select>'].map(of)).toEqual([true, true, true, true]);
  expect(['<button></button>', '<div></div>', '<input type="button">', '<input type="checkbox">'].map(of)).toEqual([false, false, false, false]);
});

test('an editor is typed in only while the cursor is in it', () => {
  typed.mockReturnValue(true);
  const editor = draw('<div contenteditable="true" tabindex="0">const a</div>');
  expect(writeInField(editor, 'uno')).toBe(false);
  editor.focus();
  must(document.getSelection()).collapse(editor.firstChild, 7);
  expect(writeInField(editor, 'uno')).toBe(true);
  expect(typed).toHaveBeenLastCalledWith('insertText', false, ' uno');
  must(document.getSelection()).collapse(editor.firstChild, 0);
  writeInField(editor, 'due');
  expect(typed).toHaveBeenLastCalledWith('insertText', false, 'due');
  must(document.getSelection()).removeAllRanges();
  writeInField(editor, 'tre');
  expect(typed).toHaveBeenLastCalledWith('insertText', false, 'tre');
});
