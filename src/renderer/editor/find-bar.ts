// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a find bar does (createFindBar in find.ts builds it): search, step, replace, its options and its history.
import { documentRegExp, documentReplacement, nextMatchIndex, MATCH_LIMIT } from '../../../shared/src/text-search';
import type { DocumentMatch } from '../../../shared/src/text-search';
import { readHistory, pushHistory } from '../ui/find/find-history';
import { present } from '../../common/present';
import { saidBy } from '../../common/unknown-values';
import type { FindOption, FindTarget, OpenOptions } from './find-types';

/** A find bar: its elements, its options and what it is searching for now. */
export interface BarState {
  readonly mac: boolean;
  readonly bar: HTMLElement;
  readonly target: FindTarget;
  readonly input: HTMLTextAreaElement;
  readonly replaceInput: HTMLTextAreaElement;
  readonly replaceRow: HTMLElement;
  readonly toggle: HTMLElement;
  readonly countEl: HTMLElement;
  readonly options: Record<FindOption, boolean>;
  readonly historyAt: Record<'find' | 'replace', number>;
  readonly onReplaceInSource: (() => void) | null;
  /** Shows or hides the replace row (find.ts). */
  readonly showReplace: (show: boolean) => void;
  regex: RegExp | null | undefined;
  scope: DocumentMatch[] | null;
  inputTimer: ReturnType<typeof setTimeout> | undefined;
}

/** The number of lines of a textarea's text, to size it (at most 5 shown). */
export function sizeToLines(textarea: HTMLTextAreaElement) {
  textarea.rows = Math.min(5, Math.max(1, textarea.value.split('\n').length));
}

/** `run` when the bar's `selector` is clicked. */
export function onClick(bar: HTMLElement, selector: string, run: () => void): void {
  present(bar.querySelector(selector), selector).addEventListener('click', run);
}

export const isOpen = (s: BarState) => s.bar.style.display !== 'none';

function buildRegex(s: BarState): RegExp | null | undefined {
  if (!s.input.value) return null;
  try {
    s.countEl.title = '';
    return documentRegExp({ query: s.input.value, isRegex: s.options.isRegex, matchCase: s.options.matchCase, wholeWord: s.options.wholeWord });
  } catch (err) {
    s.countEl.title = saidBy(err);
    return undefined;
  }
}

function countOf(s: BarState, list: DocumentMatch[]) {
  if (!list.length) return 'No results';
  const idx = s.target.activeIndex(list);
  const total = list.length >= MATCH_LIMIT ? `${MATCH_LIMIT}+` : String(list.length);
  return idx >= 0 ? `${idx + 1} of ${total}` : `${total} found`;
}

/** The count, and what the target did not search. */
export function countText(s: BarState, list = s.target.matches()) {
  if (!s.regex) return s.regex === undefined ? 'Invalid' : '';
  return countOf(s, list) + (s.target.note?.() ?? '');
}

/** Search again for what is typed, with the options, and say how many there are. */
export function findAll(s: BarState) {
  clearTimeout(s.inputTimer);
  s.inputTimer = undefined;
  s.regex = buildRegex(s);
  s.bar.classList.toggle('is-invalid', s.regex === undefined);
  s.target.setQuery(s.regex || null, s.options.inSelection ? s.scope : null);
  s.countEl.textContent = countText(s);
}

/** Go to match `idx` of a list that has matches (step and goToFrom check). */
function goTo(s: BarState, idx: number) {
  const list = s.target.matches();
  const i = ((idx % list.length) + list.length) % list.length;
  s.target.reveal(present(list[i], 'match'));
  s.countEl.textContent = countText(s);
}

export function step(s: BarState, direction: number) {
  if (s.inputTimer !== undefined) findAll(s);
  const list = s.target.matches();
  if (!list.length) return;
  const sel = s.target.selection();
  goTo(s, nextMatchIndex(list, sel.from, sel.to, direction));
  pushHistory('find', s.input.value);
}

/** The first match at or after `pos` (round the end), as the bar shows when it opens or the query changes. */
export function goToFrom(s: BarState, pos: number) {
  const list = s.target.matches();
  if (!list.length) {
    s.countEl.textContent = countText(s, list);
    return;
  }
  const idx = list.findIndex((m) => m.from >= pos);
  goTo(s, idx < 0 ? 0 : idx);
}

function replacementFor(s: BarState, match: DocumentMatch, text: string): string {
  return documentReplacement(present(s.regex, 'search pattern'), { ...s.options, query: s.input.value }, { text, match }, s.replaceInput.value);
}

export function replaceOne(s: BarState) {
  if (!s.target.canReplace() || !s.regex) return;
  const list = s.target.matches();
  if (!list.length) return;
  const current = s.target.activeIndex(list);
  // The first press selects the match, as VS Code does when the cursor is elsewhere.
  if (current < 0) {
    goToFrom(s, s.target.selection().from);
    return;
  }
  const match = present(list[current], 'current match');
  const insert = replacementFor(s, match, s.target.text());
  s.target.replace({ from: match.from, to: match.to, insert }, 'input.replace');
  pushHistory('find', s.input.value);
  pushHistory('replace', s.replaceInput.value);
  goToFrom(s, match.from + insert.length);
}

export function replaceAll(s: BarState) {
  if (!s.target.canReplace() || !s.regex) return;
  const list = s.target.matches();
  if (!list.length) return;
  const text = s.target.text();
  const changes = list.map((m) => ({ from: m.from, to: m.to, insert: replacementFor(s, m, text) }));
  s.target.replace(changes, 'input.replace.all');
  pushHistory('find', s.input.value);
  pushHistory('replace', s.replaceInput.value);
  s.countEl.textContent = `Replaced ${changes.length}`;
}

export function selectAllMatches(s: BarState) {
  if (s.inputTimer !== undefined) findAll(s);
  const list = s.target.matches();
  if (!list.length) return;
  pushHistory('find', s.input.value);
  s.target.selectAll(list, s.target.activeIndex(list));
}

export function setOption(s: BarState, opt: FindOption, value = !s.options[opt]) {
  s.options[opt] = value;
  const button = s.bar.querySelector<HTMLElement>(`.cm-find-opt[data-opt="${opt}"]`);
  if (button) {
    button.classList.toggle('on', value);
    button.setAttribute('aria-pressed', String(value));
  }
  if (opt === 'preserveCase') return;
  if (opt === 'inSelection') s.scope = value ? s.target.scopeFromSelection() : null;
  findAll(s);
  if (opt !== 'inSelection' && s.target.matches().length) goToFrom(s, s.target.selection().from);
}

/** The bar in sight, with the options its target has, the replace row when asked. */
function showBar(s: BarState, replace: boolean, canReplace: boolean) {
  s.toggle.style.display = canReplace || s.onReplaceInSource ? '' : 'none';
  present(s.bar.querySelector<HTMLElement>('.cm-find-in-selection'), 'in-selection option').style.display = s.target.scopeFromSelection() ? '' : 'none';
  const wasOpen = isOpen(s);
  s.bar.style.display = 'flex';
  if (replace) s.showReplace(true);
  if (!wasOpen && s.options.inSelection) setOption(s, 'inSelection', false);
}

/** What to find, from what is selected in the target when `seed`. */
function fillFind(s: BarState, seed: boolean) {
  const seeded = seed ? s.target.seed() : '';
  if (seeded) s.input.value = seeded;
  sizeToLines(s.input);
  s.historyAt.find = -1;
}

function focusField(s: BarState, replace: boolean, canReplace: boolean) {
  const field = replace && s.input.value && canReplace ? s.replaceInput : s.input;
  field.focus();
  field.select();
}

/**
 * Show the bar: with what is selected (or the word at the cursor) as what
 * to find when `seed`, on the first match from the cursor when `reveal`,
 * the focus in its field when `focus`.
 */
export function open(s: BarState, { replace = false, seed = true, reveal = true, focus = true }: OpenOptions = {}) {
  const canReplace = s.target.canReplace();
  showBar(s, replace, canReplace);
  fillFind(s, seed);
  findAll(s);
  if (reveal && s.target.matches().length) goToFrom(s, s.target.selection().from);
  if (focus) focusField(s, replace, canReplace);
}

export function close(s: BarState, { focus = true }: { focus?: boolean } = {}) {
  if (!isOpen(s)) return;
  pushHistory('find', s.input.value);
  clearTimeout(s.inputTimer);
  s.inputTimer = undefined;
  s.bar.style.display = 'none';
  s.regex = null;
  s.target.setQuery(null);
  s.countEl.textContent = '';
  if (focus) s.target.focus();
}

/** Next or previous match from the editor's keys: the bar opens again with what was last searched. */
export function findNext(s: BarState, direction: number) {
  if (!s.input.value) {
    open(s);
    return;
  }
  if (!isOpen(s)) open(s, { seed: false, reveal: false, focus: false });
  step(s, direction);
}

/** Cmd+E: the selection (or the word at the cursor) becomes what to find, without opening the bar. */
export function useSelection(s: BarState) {
  const seeded = s.target.seed();
  if (!seeded) return;
  s.input.value = seeded;
  sizeToLines(s.input);
  if (isOpen(s)) findAll(s);
}

/** Up and Down in a field: the earlier and later entries of its history. */
export function browseHistory(s: BarState, field: HTMLTextAreaElement, kind: 'find' | 'replace', direction: number) {
  const list = readHistory(kind);
  if (!list.length) return false;
  let at = s.historyAt[kind];
  if (at < 0) at = list.length;
  at = Math.max(0, Math.min(list.length, at + direction));
  s.historyAt[kind] = at;
  field.value = at === list.length ? '' : present(list[at], 'history entry');
  sizeToLines(field);
  field.selectionStart = field.selectionEnd = field.value.length;
  if (field === s.input) findAll(s);
  return true;
}
