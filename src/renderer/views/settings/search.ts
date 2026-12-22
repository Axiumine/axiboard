// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search box of the Settings page (settings-search.js): the settings that
// have what is typed in their title first, then those that need their
// description to match. A result leads to its setting, in its tab. The
// settings are read from the page as it is drawn, so the sections that draw
// themselves (Editor, Node Knowledge, Prompt improver) are searched too. What
// matches, and in which order, is the shared model's, as on the phone.
import * as SettingsModel from '../../../../shared/src/settings-model';
import { mountSettingsSearchResults } from './SearchResults';
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';

/** How long the setting a result led to stays marked. */
const SETTINGS_SEARCH_FOUND_MS = 2000;

const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** `text` as HTML, with the words of `query` marked. */
export function settingsSearchMark(text: string, query: string): string {
  return SettingsModel.searchParts(text, query).map(p => (p.match ? `<mark>${esc(p.text)}</mark>` : esc(p.text))).join('');
}

type Entry = { field: HTMLElement; title: string; description: string; where: string };

/** The results' HTML as text (SettingsSearchResults draws the same markup; the tests read this one): the title matches, then the description matches, `data-index` running over both. */
export function settingsSearchResultsHtml(found: { titles: Entry[]; descriptions: Entry[] } & Record<string, Entry[]>, query: string): string {
  let index = 0;
  const group = (heading: string, entries: Entry[]) => (entries.length ? `<div class="settings-section-title">${heading}</div>
    <div class="settings-search-group">${entries.map(e => `<button type="button" class="settings-search-result" data-index="${index++}">
      <span class="settings-search-where">${esc(e.where)}</span>
      <span class="settings-label">${settingsSearchMark(e.title, query)}</span>
      <span class="settings-description">${settingsSearchMark(e.description, query)}</span>
    </button>`).join('')}</div>` : '');
  return SettingsModel.SEARCH_GROUPS.map(({ key, label }) => group(label, found[key] || [])).join('');
}

/** An element's text on one line (a locked CLI toggle's own description, not why it is locked). */
function searchText(el: HTMLElement | null): string {
  if (!el) return '';
  const original = el.dataset.originalText;
  // A locked toggle keeps its own description, as HTML, in data-original-text.
  const copy = original ? new DOMParser().parseFromString(original, 'text/html').body : el.ownerDocument.importNode(el, true);
  copy.querySelectorAll('br').forEach(br => br.replaceWith(' '));
  return (copy.textContent || '').replace(/\s+/g, ' ').trim();
}

/** The settings the page has, in its order: tab by tab, then from the top of each. */
function searchEntries(form: HTMLElement): Entry[] {
  return [...form.querySelectorAll<HTMLElement>('.settings-field')].map((field) => {
    const pane = field.closest<HTMLElement>('.settings-pane');
    const tab = pane && form.querySelector<HTMLElement>(`.settings-tab[data-tab="${pane.dataset.tab}"]`);
    if (tab?.hidden || field.closest('[hidden]:not(.settings-pane)')) return null;
    const tabName = tab ? (tab.textContent || '').trim() : '';
    const section = (field.closest('.settings-section')?.querySelector('.settings-section-title')?.textContent || '').trim();
    return {
      field,
      title: searchText(field.querySelector<HTMLElement>('.settings-label')),
      description: searchText(field.querySelector<HTMLElement>('.settings-description')),
      where: SettingsModel.searchWhere(tabName, section),
    };
  }).filter((e): e is Entry => e !== null);
}

type Timed = HTMLElement & { _foundTimer?: ReturnType<typeof setTimeout> };

/**
 * Wires the search box of the page drawn in `form`. While it holds something,
 * the results take the place of the tabs and the settings (`searching` on the
 * form). A result shows its setting again, in its tab, and marks it.
 */
export function bindSettingsSearch(form: HTMLElement): () => void {
  const input = present(form.querySelector<HTMLInputElement>('.settings-search-input'), 'search box');
  const status = present(form.querySelector<HTMLElement>('.settings-search-status'), 'search status');
  const results = present(form.querySelector<HTMLElement>('.settings-search-results'), 'search results');
  const scroller = present(form.parentElement, 'scroller of the settings');
  let found: Entry[] = [];
  let drawn = '';
  const buttons = () => [...results.querySelectorAll<HTMLElement>('.settings-search-result')];

  function update() {
    const query = input.value.trim();
    const focused = buttons().findIndex(button => button === document.activeElement);
    const was = found[focused];
    form.classList.toggle('searching', !!query);
    results.hidden = !query;
    const lists: { titles: Entry[]; descriptions: Entry[] } & Record<string, Entry[] | undefined> = { ...SettingsModel.searchSettings<Entry>(query ? searchEntries(form) : [], query) };
    found = [...lists.titles, ...lists.descriptions];
    const say = SettingsModel.searchStatus(query, found.length);
    if (status.textContent !== say) status.textContent = say;
    // Drawn again only when it changed (what a redraw would show), as the innerHTML version did.
    const shown = JSON.stringify([query, SettingsModel.SEARCH_GROUPS.map(({ key }) => (lists[key] || []).map(e => [e.where, e.title, e.description]))]);
    if (shown === drawn) return;
    drawn = shown;
    mountSettingsSearchResults(results, lists, query);
    if (!was || !query) return;
    const same = found.findIndex(e => e.where === was.where && e.title === was.title);
    (buttons()[same >= 0 ? same : Math.min(focused, found.length - 1)] || input).focus();
  }
  function clear() {
    input.value = '';
    update();
    scroller.scrollTop = 0;
  }
  function show({ field }: Entry) {
    clear();
    const pane = field.closest<HTMLElement>('.settings-pane');
    if (pane) {
      const tab = present(form.querySelector<HTMLElement>(`.settings-tab[data-tab="${pane.dataset.tab}"]`), 'tab of the setting');
      tab.click();
      const own = tab.getBoundingClientRect();
      const bar = present(tab.parentElement, 'tab bar').getBoundingClientRect();
      present(tab.parentElement, 'tab bar').scrollLeft += Math.max(0, own.right - bar.right) + Math.min(0, own.left - bar.left);
    }
    const head = present(form.querySelector<HTMLElement>('.settings-head'), 'head of the settings').offsetHeight;
    const box = field.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    scroller.scrollTop += box.top - view.top - head - Math.max(0, (view.height - head - box.height) / 2);
    field.tabIndex = -1;
    field.focus({ preventScroll: true });
    const timed = field as Timed;
    clearTimeout(timed._foundTimer);
    field.classList.add('settings-field-found');
    timed._foundTimer = setTimeout(() => field.classList.remove('settings-field-found'), SETTINGS_SEARCH_FOUND_MS);
  }

  input.addEventListener('input', () => { update(); scroller.scrollTop = 0; });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); clear(); return; }
    if (!found.length) return;
    if (e.key === 'Enter') { e.preventDefault(); show(present(found[0], 'first result')); }
    if (e.key === 'ArrowDown') { e.preventDefault(); buttons()[0]?.focus(); }
  });
  results.addEventListener('click', (e) => {
    const button = elementOf(e.target)?.closest<HTMLElement>('.settings-search-result');
    if (button) show(present(found[Number(button.dataset.index)], 'result of the button'));
  });
  results.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clear(); input.focus(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const all = buttons();
    const i = all.findIndex(button => button === document.activeElement);
    const next = ({ ArrowDown: all[i + 1] || all[i], ArrowUp: all[i - 1] || input } as Record<string, HTMLElement | undefined>)[e.key];
    if (i < 0 || !next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  });
  const observer = new MutationObserver(() => { if (form.classList.contains('searching')) update(); });
  form.querySelectorAll('.settings-tabs, .settings-pane, .settings-form > .settings-section').forEach((part) => {
    observer.observe(part, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  });
  return () => observer.disconnect();
}
