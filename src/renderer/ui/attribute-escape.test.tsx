// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Values from outside the app (a file name on disk, a folder path, a session's title) put inside a
// quoted attribute of markup: a quote in them stays in the value and adds no attribute.
import { describe, expect, test } from 'vitest';
import { promptDialogHtml } from './prompt-dialog';
import { NewProjectController } from '../views/new-project/new-project-controller';
import { first, must } from '../../../testing/must';
import { setInnerHtml } from '../../../testing/test-dom';
import { wireProjectPage } from '../app/wire/project-page';
import { wireShell } from '../app/wire/shell';

wireProjectPage();
wireShell();

const HOSTILE = 'a" autofocus onfocus="alert(1)\' x=\'y';

/** Every attribute of the markup, by element. */
function attributes(html: string): { el: HTMLElement; names: string[] }[] {
  const box = setInnerHtml(document.createElement('div'), html);
  return [...box.querySelectorAll<HTMLElement>('*')].map((el) => ({ el, names: el.getAttributeNames() }));
}

describe('a quote in a value stays in its attribute', () => {
  test('the prompt dialog (rename a file, a session, a project)', () => {
    const html = promptDialogHtml({ title: 'Rename', value: HOSTILE, placeholder: HOSTILE, min: HOSTILE, type: 'text' });
    const box = setInnerHtml(document.createElement('div'), html);
    const input = must(box.querySelector<HTMLInputElement>('#ws-prompt-input'));
    expect(input.getAttribute('value')).toBe(HOSTILE);
    expect(input.getAttribute('placeholder')).toBe(HOSTILE);
    expect(input.getAttribute('min')).toBe(HOSTILE);
    expect(input.getAttributeNames().sort((a, b) => a.localeCompare(b))).toEqual(['autocomplete', 'id', 'min', 'placeholder', 'spellcheck', 'type', 'value']);
    for (const { names } of attributes(html)) expect(names.some((n) => n.startsWith('on') || n === 'autofocus')).toBe(false);
  });

  test('the prompt dialog of a plain value is the markup it was', () => {
    const box = setInnerHtml(document.createElement('div'), promptDialogHtml({ title: 'Rename', value: 'notes & <draft>.md', placeholder: 'Name' }));
    const input = first(box, '#ws-prompt-input');
    const expected = document.createElement('input');
    for (const [name, value] of [
      ['type', 'text'],
      ['id', 'ws-prompt-input'],
      ['autocomplete', 'off'],
      ['spellcheck', 'false'],
      ['placeholder', 'Name'],
      ['value', 'notes & <draft>.md'],
    ] satisfies [string, string][]) {
      expected.setAttribute(name, value);
    }
    expect(input.outerHTML).toBe(expected.outerHTML);
  });

  test('the New project preview (a folder found on disk)', () => {
    const folder = `/work/${HOSTILE}`;
    const html = new NewProjectController({ name: 'Demo', folders: [{ path: folder, mode: 'in-place' }] }).previewHtml();
    const row = attributes(html).find(({ el }) => el.classList.contains('np-preview-row'));
    expect(row?.el.getAttribute('title')).toBe(folder);
    expect(row?.names.toSorted((a, b) => a.localeCompare(b))).toEqual(['class', 'title']);
    for (const { names } of attributes(html)) expect(names.some((n) => n.startsWith('on') || n === 'autofocus')).toBe(false);
  });
});
