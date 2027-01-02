// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// clipboard.ts — copy, cut and paste through the events of the page: our own type for what is copied from a board, and
// plain text beside it. From outside: a picture is a picture, words are a text, read as Markdown.
import { marked } from 'marked';
import { copies } from '../../../../../../shared/src/workboard/copying';
import { around } from '../../../../../../shared/src/workboard/geometry';
import { fromTokens } from '../../../../../../shared/src/workboard/markdown-in';
import { checkElement } from '../../../../../../shared/src/workboard/check';
import { heightAt } from '../../../../../../shared/src/workboard/fit';
import { plainText } from '../../../../../../shared/src/workboard/rich';
import type { NewElement, Point } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { newId } from '../model/ids';
import { titleOf } from '../model/names';
import { bareChosen, remove } from './edit';
import { addPictures, isPicture } from './images';
import { add, element, middle, topOrder } from './make';

const TYPE = 'application/x-axiboard-workboard';
const TEXT_WIDTH = 360;

export function copy(kit: Kit, data: DataTransfer): boolean {
  const elements = bareChosen(kit);
  if (elements.length === 0) return false;
  data.setData(TYPE, JSON.stringify(elements));
  data.setData(
    'text/plain',
    elements
      .filter(({ kind }) => kind !== 'group')
      .map(({ id }) => {
        const found = kit.store.doc.get(id);
        return found ? titleOf(found, kit.store.doc.get) : '';
      })
      .filter(Boolean)
      .join('\n'),
  );
  return true;
}

export function cut(kit: Kit, data: DataTransfer): boolean {
  const done = copy(kit, data);
  if (done) remove(kit);
  return done;
}

function ownElements(json: string): NewElement[] {
  try {
    const value: unknown = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value.flatMap((one) => {
      const checked = checkElement(one);
      return checked.ok ? [checked.element] : [];
    });
  } catch {
    return [];
  }
}

/** Where the copies go: their middle under the pointer. */
function pasteElements(kit: Kit, elements: NewElement[], at: Point): void {
  const box = around(elements.filter(({ kind }) => kind !== 'connector').map((one) => one.box)) ?? [at[0], at[1], 0, 0];
  const own = new Map(elements.map((one) => [one.id, one.box]));
  const dx = at[0] - (box[0] + box[2] / 2);
  const dy = at[1] - (box[1] + box[3] / 2);
  add(
    kit,
    copies(elements, (id) => own.get(id) ?? kit.store.doc.get(id)?.box, { newId, dx, dy, above: topOrder(kit) }),
  );
}

export function pasteText(kit: Kit, text: string, at: Point = middle(kit)): void {
  const rich = fromTokens(marked.lexer(text));
  const height = Math.min(2000, Math.ceil(heightAt(plainText(rich), 15, TEXT_WIDTH)) + 8);
  add(kit, [element(kit, 'text', [at[0] - TEXT_WIDTH / 2, at[1] - height / 2, TEXT_WIDTH, height], { text: rich, font: 'sans', size: 15, color: 'ink', align: 'left' })]);
}

export function paste(kit: Kit, data: DataTransfer, at: Point = middle(kit)): boolean {
  const own = ownElements(data.getData(TYPE));
  const pictures = [...data.files].filter(isPicture);
  const text = data.getData('text/plain');
  if (own.length > 0) pasteElements(kit, own, at);
  else if (pictures.length > 0) void addPictures(kit, pictures, at);
  else if (text.trim()) pasteText(kit, text, at);
  else return false;
  return true;
}
