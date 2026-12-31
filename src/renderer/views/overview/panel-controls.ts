// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panel's controls (panel.ts): what each one does when it is used. setOverviewPrefs draws the page, then the
// panel (refreshOverviewPanel).
import { present } from '../../../common/present';
import { elementOf } from '../../ui/event-target';
import { inputPart, onChecked, onValue, part, selectPart } from './panel-parts';
import { typeOverviewSearch } from './panel-search';
import { outer, own, ovPanel, overviewLeftOut, search } from './panel-state';
import type { OverviewPrefs } from './panel-state';

const prefs = (): OverviewPrefs => outer.ensureOverviewPrefs();
// setOverviewPrefs draws the page, then the panel (refreshOverviewPanel).
const change = (patch: Record<string, unknown>): void => outer.setOverviewPrefs(patch);

/** The buttons on top. */
function bindButtons(el: HTMLElement): void {
  // The page's own bar has none: the page's header has New session.
  const newSession = el.querySelector<HTMLElement>('.ovp-new');
  newSession?.addEventListener('click', () => own.showOverviewNewSession(newSession));
  part(el, '.ovp-resort').addEventListener('click', () => outer.refreshSessionOverview({ resort: true }));
}

/** The search field and its clear button: the field shows the search of the page in sight (a project's has its own). */
function bindSearchField(el: HTMLElement): void {
  const input = inputPart(el, '.ovp-search-input');
  const clear = part(el, '.ovp-search-clear');
  input.value = search.current?.query || '';
  clear.hidden = !input.value;
  const searchNow = (): void => {
    clearTimeout(ovPanel.timer);
    void own.runOverviewSearch(input.value);
  };
  const empty = (): void => {
    input.value = '';
    clear.hidden = true;
    searchNow();
  };
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    typeOverviewSearch(input.value);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchNow();
    if (e.key === 'Escape' && input.value) {
      e.stopPropagation();
      empty();
    }
  });
  clear.addEventListener('click', () => {
    empty();
    input.focus();
  });
}

/** "Search in messages", which of them, and the results bar's buttons. */
function bindSearchOptions(el: HTMLElement): void {
  onChecked(inputPart(el, '.ovp-in-messages'), (inMessages) => {
    change({ search: { inMessages } });
    void own.rerunOverviewSearch();
  });
  onValue(selectPart(el, '.ovp-which'), (which) => {
    change({ search: { which } });
    void own.rerunOverviewSearch();
  });
  own.onOverviewNumber(
    inputPart(el, '.ovp-n'),
    () => prefs().search.n,
    (n) => {
      change({ search: { n } });
      void own.rerunOverviewSearch();
    },
  );
  part(el, '.ovp-restore').addEventListener('click', () => {
    overviewLeftOut.clear();
    own.refreshOverviewTab();
  });
  part(el, '.ovp-stop').addEventListener('click', () => {
    void own.stopOverviewResults();
  });
}

function onAgentChosen(event: Event): void {
  const chosen = elementOf(event.target);
  if (chosen instanceof HTMLSelectElement && chosen.classList.contains('ovp-agent')) change({ filters: { agent: chosen.value } });
}

/** Which sessions, and the filters. */
function bindFilters(el: HTMLElement): void {
  // Sessions.
  onChecked(inputPart(el, '.ovp-include-closed'), (includeClosed) => change({ includeClosed }));
  onChecked(inputPart(el, '.ovp-show-archived'), (showArchived) => change({ showArchived }));
  // Filter.
  onValue(selectPart(el, '.ovp-status'), (status) => change({ filters: { status } }));
  onValue(selectPart(el, '.ovp-pinned'), (pinned) => change({ filters: { pinned } }));
  part(el, '.ovp-clis').addEventListener('change', () => {
    const clis = [...el.querySelectorAll<HTMLInputElement>('.ovp-clis input:checked')].map((box) => box.value);
    change({ filters: { clis } });
  });
  onValue(selectPart(el, '.ovp-period'), (period) => change({ filters: { period } }));
  onValue(selectPart(el, '.ovp-place'), (place) => change({ filters: { place: own.overviewPlaceFromValue(place) } }));
  // The Agent select comes and goes with the agents of the sessions: heard on the panel's element, once.
  el.addEventListener('change', onAgentChosen);
  // The agent filter has no default of its own: emptied, it goes.
  part(el, '.ovp-reset-filters').addEventListener('click', () => change({ filters: { ...outer.overviewDefaults().filters, ...(prefs().filters.agent ? { agent: '' } : {}) } }));
}

/** Sort and group. */
function bindOrder(el: HTMLElement): void {
  // Sort: desc is each sort's own order (newest first, A to Z), asc reverses it.
  onValue(selectPart(el, '.ovp-sort'), (by) => change({ sort: { by } }));
  part(el, '.ovp-dir').addEventListener('click', () => change({ sort: { dir: prefs().sort.dir === 'asc' ? 'desc' : 'asc' } }));

  // Group.
  onValue(selectPart(el, '.ovp-group'), (by) => change({ group: { by } }));
  for (const seg of el.querySelectorAll<HTMLElement>('.ovp-seg')) {
    seg.addEventListener('click', (e) => {
      const chosen = present(elementOf(e.target), 'segment').closest('button')?.dataset.value;
      if (!chosen) return;
      const key = String(seg.dataset.pref);
      change({ group: { [key]: key === 'fit' ? chosen === 'fit' : chosen } });
    });
  }
}

function bindLayout(el: HTMLElement): void {
  onValue(selectPart(el, '.ovp-layout'), (mode) => change({ layout: { mode } }));
  own.onOverviewNumber(
    inputPart(el, '.ovp-cols'),
    () => prefs().layout.cols,
    (cols) => change({ layout: { cols } }),
  );
  own.onOverviewNumber(
    inputPart(el, '.ovp-rows'),
    () => prefs().layout.rows,
    (rows) => change({ layout: { rows } }),
  );
  own.onOverviewSlider(inputPart(el, '.ovp-card-width'), 'cardWidth');
  own.onOverviewSlider(inputPart(el, '.ovp-card-height'), 'cardHeight');
  part(el, '.ovp-reset-view').addEventListener('click', () => change({ layout: outer.overviewDefaults().layout }));
}

/** Every control of the markup just drawn in `el`. */
export function bindOverviewPanel(el: HTMLElement): void {
  bindButtons(el);
  bindSearchField(el);
  bindSearchOptions(el);
  bindFilters(el);
  bindOrder(el);
  bindLayout(el);
}

/** A number field: kept in its limits (normalizeOverviewPrefs clamps it), and what was saved shown; anything but a number puts the saved one back. */
export function onOverviewNumber(input: HTMLInputElement, saved: () => number, apply: (value: number) => void): void {
  input.addEventListener('change', () => {
    const value = Number(input.value);
    if (input.value.trim() !== '' && Number.isFinite(value)) apply(value);
    input.value = String(saved());
  });
}

/** A card size slider: its number follows the thumb, and the page follows once a frame. */
export function onOverviewSlider(input: HTMLInputElement, key: string): void {
  input.addEventListener('input', () => {
    ovPanel.sliders[key] = Number(input.value);
    part(present(input.parentElement, 'slider field'), 'output').textContent = `${input.value} px`;
    if (ovPanel.frame) return;
    ovPanel.frame = requestAnimationFrame(() => {
      ovPanel.frame = 0;
      const layout = ovPanel.sliders;
      ovPanel.sliders = {};
      outer.setOverviewPrefs({ layout });
    });
  });
}
