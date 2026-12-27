// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of places over the top of the editor (usages, implementations), in
// the look of Go to Symbol: filtered as you type, Up, Down, Page Up, Page Down
// and Enter or a click to go to one, Escape to stay.
import type { EditorView } from '@codemirror/view';
import { maybe } from '../../common/maybe';
import { editorContext } from './prefs';
import { openPlace } from './places';
import type { Place } from './places';

const MAX_ROWS = 500;
const PAGE = 10;

const openLists = new WeakMap<HTMLElement, () => void>();

function element(tag: string, className: string, text = ''): HTMLElement {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;
  return made;
}

/** A file as the list names it: its name in the editor's own folder, else its last two folders. */
function shortFile(here: string | null | undefined, file: string): string {
  const path = file.replaceAll('\\', '/');
  const own = (here ?? '').replaceAll('\\', '/');
  const folder = own.slice(0, own.lastIndexOf('/') + 1);
  const rest = folder && path.startsWith(folder) ? path.slice(folder.length) : '';
  return rest && !rest.includes('/') ? rest : path.split('/').slice(-3).join('/');
}

/** The places whose file, line text or name holds every word of `query`. */
function filterPlaces(places: Place[], query: string): Place[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return places.filter((p) => {
    const text = `${p.file} ${p.text ?? ''} ${p.name ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

class PlaceList {
  private readonly box = element('div', 'cm-symbol-picker cm-place-list');
  private readonly input = document.createElement('input');
  private readonly list = element('div', 'cm-symbol-list');
  private shown: Place[] = [];
  private active = 0;
  private isOpen = false;
  private readonly view: EditorView;
  private readonly places: Place[];

  constructor(view: EditorView, places: Place[], title: string) {
    this.view = view;
    this.places = places;
    this.input.type = 'text';
    this.input.className = 'terminal-search-input cm-symbol-input';
    this.input.placeholder = title;
    this.input.spellcheck = false;
    this.input.setAttribute('aria-label', title);
    this.list.setAttribute('role', 'listbox');
    this.box.append(this.input, this.list);
    this.input.addEventListener('input', () => {
      this.active = 0;
      this.render();
    });
    this.input.addEventListener('keydown', (e) => {
      this.onKey(e);
    });
    this.input.addEventListener('blur', () => {
      this.close(false);
    });
  }

  open(parent: HTMLElement): void {
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    parent.appendChild(this.box);
    this.isOpen = true;
    openLists.set(parent, () => {
      this.close(false);
    });
    this.render();
    this.input.focus();
  }

  close(focus = true): void {
    // Taking the box out blurs its field, which closes it again.
    if (!this.isOpen) return;
    this.isOpen = false;
    this.box.remove();
    if (focus) this.view.focus();
  }

  private row(place: Place, index: number): HTMLElement {
    const row = element('div', 'cm-symbol-row');
    row.setAttribute('role', 'option');
    row.title = `${place.file}:${place.line + 1}`;
    const { file } = this.view.state.facet(editorContext);
    const where = `${shortFile(file, place.file)}:${place.line + 1}`;
    row.append(element('span', 'cm-place-text', place.text || place.name || where), element('span', 'cm-symbol-container', place.name && place.text ? `${place.name}  ${where}` : where));
    row.addEventListener('mousedown', (e) => {
      e.preventDefault();
      this.active = index;
      this.accept();
    });
    return row;
  }

  private render(): void {
    this.shown = filterPlaces(this.places, this.input.value).slice(0, MAX_ROWS);
    const rows = this.shown.map((place, i) => this.row(place, i));
    this.list.replaceChildren(...(rows.length ? rows : [element('div', 'cm-symbol-empty', 'No matching places')]));
    this.move(0);
  }

  private move(by: number): void {
    this.active = Math.max(0, Math.min(this.shown.length - 1, this.active + by));
    [...this.list.children].forEach((row, i) => {
      const on = i === this.active && this.shown.length > 0;
      row.classList.toggle('active', on);
      if (on) row.scrollIntoView({ block: 'nearest' });
    });
  }

  private accept(): void {
    const place = maybe(this.shown[this.active]);
    if (!place) return;
    this.close();
    void openPlace(this.view, place);
  }

  private onKey(e: KeyboardEvent): void {
    const keys: Record<string, () => void> = {
      Escape: () => {
        this.close();
      },
      Enter: () => {
        this.accept();
      },
      ArrowDown: () => {
        this.move(1);
      },
      ArrowUp: () => {
        this.move(-1);
      },
      PageDown: () => {
        this.move(PAGE);
      },
      PageUp: () => {
        this.move(-PAGE);
      },
    };
    const run = Object.hasOwn(keys, e.key) ? keys[e.key] : undefined;
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  }
}

/** Show `places` over the editor, with `title` in the empty field. */
function showPlaceList(view: EditorView, places: Place[], title: string): void {
  const parent = view.dom.parentElement;
  if (!parent) return;
  openLists.get(parent)?.();
  new PlaceList(view, places, title).open(parent);
}

export { showPlaceList, filterPlaces, shortFile };
