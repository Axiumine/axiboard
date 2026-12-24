// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edit-store.ts — the Overview of a project while it is composed, as an app holds it: what the user does to it, what is said
// of each step, and its save. It lives until it is saved or given up, whatever is on screen meanwhile.
//
// A save that finds another layout in its place stops with `found`: `loadFound` shows that one, `keepMine` saves over it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { OverviewLayoutDto } from '../remote/dto-overview';
import * as Steps from './edit';
import type { Direction, Drop, Edit, EditScope, Items, StartFrom, StepInfo } from './edit';
import { saveEdit, type LayoutPort } from './edit-save';
import { ALREADY, addedText, movedText, removedText, resizedText, startedText, stayedText } from './edit-words';
import { addWidget, moveWidget, removeWidget, resizeWidget } from './layout';
import type { Placed } from './types';

/** What there is to say of the last step, and how many there were: the same words twice are said twice. */
interface LastStep extends StepInfo {
  turn: number;
  /** Its widget was just added. */
  isNew: boolean;
}

interface EditState {
  edit: Edit;
  last: LastStep;
  isSaving: boolean;
  /** Why the last save failed. */
  error: string | null;
  /** What the last save found in its place, until the user says which one to keep. */
  found: OverviewLayoutDto | null;
}

/** A store of React's useSyncExternalStore. */
class EditStore {
  readonly projectId: string;
  readonly #port: LayoutPort;
  readonly #listeners = new Set<() => void>();
  #state: EditState;
  #saving: Promise<OverviewLayoutDto | null> | null = null;

  constructor(projectId: string, answer: OverviewLayoutDto, port: LayoutPort) {
    this.projectId = projectId;
    this.#port = port;
    this.#state = { edit: Steps.startEdit(answer), last: { text: '', id: null, turn: 0, isNew: false }, isSaving: false, error: null, found: null };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  readonly state = (): EditState => this.#state;

  /** Something would be lost if it were given up now. */
  get isUnsaved(): boolean {
    return Steps.isChanged(this.#state.edit);
  }

  /** In the first free place. */
  add(id: string): void {
    this.#stepOf(id, addWidget(this.#state.edit.items, id), addedText);
  }

  remove(id: string): void {
    this.#step(removeWidget(this.#state.edit.items, id), { text: removedText(id), id });
  }

  move(id: string, x: number, y: number): void {
    this.#stepOf(id, moveWidget(this.#state.edit.items, id, x, y), movedText);
  }

  resize(id: string, w: number, h: number): void {
    if (!this.#stepOf(id, Steps.stretchWidget(this.#state.edit.items, id, w, h), resizedText)) this.#sayStayed(id, 'size');
  }

  /** One step with an arrow. */
  nudge(id: string, to: Direction): void {
    if (!this.#stepOf(id, Steps.nudgeWidget(this.#state.edit.items, id, to), movedText)) this.#sayStayed(id, 'place');
  }

  /** A size chosen by its numbers: a widget that would go past the last column moves to the left. */
  setSize(id: string, w: number, h: number): void {
    if (!this.#stepOf(id, resizeWidget(this.#state.edit.items, id, w, h), resizedText)) this.#sayStayed(id, 'size');
  }

  /** To a place of the reading order, where the widgets are a list. */
  order(id: string, to: number): void {
    if (!this.#stepOf(id, Steps.orderWidget(this.#state.edit.items, id, to), movedText)) this.#sayStayed(id, 'place');
  }

  /** What was dragged is let go: a widget by itself or by its corner, or one from the catalogue. */
  drop(id: string, to: Drop): void {
    const { items } = this.#state.edit;
    const text = items.some((item) => item.id === id) ? movedText : addedText;
    this.#stepOf(id, Steps.dropWidget(items, id, to), 'w' in to ? resizedText : text);
  }

  startFrom(from: StartFrom): void {
    const items = Steps.itemsFrom(from);
    if (this.#step(items, { text: startedText(from, items.length), id: null }) || this.#state.isSaving) return;
    this.#keep({ last: this.#next({ text: ALREADY[from], id: null }, false) });
  }

  undo(): void {
    const last = this.#state.edit.past.at(-1);
    if (last) this.#go(Steps.undo(this.#state.edit), { text: `Undone: ${last.text}`, id: last.id });
  }

  redo(): void {
    const next = this.#state.edit.future.at(-1);
    if (next) this.#go(Steps.redo(this.#state.edit), next);
  }

  setScope(scope: EditScope): void {
    if (!this.#state.isSaving) this.#keep({ edit: { ...this.#state.edit, scope }, error: null });
  }

  /** What the project shows from now on, once it is saved; null when it was not, and the edit goes on. Asked again while it saves, it is the same save. */
  save(): Promise<OverviewLayoutDto | null> {
    this.#saving ??= this.#save(this.#state.edit).finally(() => { this.#saving = null; });
    return this.#saving;
  }

  /** Shows the layout that was found, in place of what was composed. */
  loadFound(): void {
    const { edit, found } = this.#state;
    if (found) this.#go(Steps.loadFound(edit, found, { text: 'The Overview changed on another device', id: null }), { text: 'The new Overview is here', id: null });
  }

  /** Saves over the layout that was found. */
  keepMine(): Promise<OverviewLayoutDto | null> {
    const { edit, found } = this.#state;
    if (found) this.#keep({ edit: Steps.rebased(edit, found) });
    return this.save();
  }

  /** Goes back to the edit without choosing. */
  closeFound(): void {
    this.#keep({ found: null });
  }

  async #save(edit: Edit): Promise<OverviewLayoutDto | null> {
    if (Steps.isAsSaved(edit)) return edit.base;
    this.#keep({ isSaving: true, error: null, found: null });
    const result = await saveEdit(this.#port, this.projectId, edit);
    this.#keep({
      isSaving: false,
      error: result.state === 'failed' ? result.message : null,
      found: result.state === 'changed' ? result.found : null,
    });
    return result.state === 'saved' ? result.shown : null;
  }

  /** A step of one widget, told with where it is after it. */
  #stepOf(id: string, items: Items, text: (item: Placed) => string): boolean {
    const item = items.find((one) => one.id === id);
    return item !== undefined && this.#step(items, { text: text(item), id });
  }

  #step(items: Items, info: StepInfo): boolean {
    const { edit } = this.#state;
    const next = Steps.step(edit, items, info);
    return next !== edit && this.#go(next, info);
  }

  /** What is being saved stays as it is until the answer. */
  #go(edit: Edit, info: StepInfo): boolean {
    if (this.#state.isSaving) return false;
    const { items } = this.#state.edit;
    const isNew = info.id !== null && !items.some(({ id }) => id === info.id);
    this.#keep({ edit, error: null, found: null, last: this.#next(info, isNew) });
    return true;
  }

  /** It had nowhere to go, or it is as small as it can be: said, as nothing on screen shows it. */
  #sayStayed(id: string, what: 'place' | 'size'): void {
    const item = this.#state.edit.items.find((one) => one.id === id);
    if (item) this.#keep({ last: this.#next({ text: stayedText(item, what), id }, false) });
  }

  #next({ text, id }: StepInfo, isNew: boolean): LastStep {
    return { text, id, isNew, turn: this.#state.last.turn + 1 };
  }

  #keep(changed: Partial<EditState>): void {
    this.#state = { ...this.#state, ...changed };
    for (const listener of [...this.#listeners]) listener();
  }
}

export type { EditState };
export { EditStore };
