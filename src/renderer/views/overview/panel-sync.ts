// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Each of the panel's controls as the prefs say (panel.ts), the ones that do nothing now hidden or switched off.
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { present } from '../../../common/present';
import { activeElementInPage } from '../sidebar/owner-document';
import { inProjectScope } from './panel-choices';
import { inputPart, part, selectPart } from './panel-parts';
import { outer, own, ovPanel } from './panel-state';
import type { OverviewPlace } from './panel-state';
import type { OverviewPrefs } from './session-overview-model';

/** A field's value, but the one the user is typing in. */
function setValue(input: HTMLInputElement | HTMLSelectElement, value: number): void {
  if (activeElementInPage() !== input) input.value = String(value);
}

function setPressed(button: HTMLElement, on: boolean): void {
  button.setAttribute('aria-pressed', String(on));
  button.classList.toggle('active', on);
}

function syncSearch(el: HTMLElement, prefs: OverviewPrefs): void {
  const { inMessages, which, n } = prefs.search;
  inputPart(el, '.ovp-in-messages').checked = inMessages;
  selectPart(el, '.ovp-which').value = which;
  part(el, '.ovp-which').hidden = !inMessages;
  setValue(inputPart(el, '.ovp-n'), n);
  part(el, '.ovp-n').hidden = !inMessages || which === 'all';
}

// Sessions: archived ones are closed ones, so Show archived waits for closed
// ones. "Not running" is made of closed ones: they are included then.
function syncSessions(el: HTMLElement, prefs: OverviewPrefs): void {
  const closed = SessionViewModel.includesClosed(prefs);
  const include = inputPart(el, '.ovp-include-closed');
  include.checked = closed;
  include.disabled = prefs.filters.status === 'stopped';
  include.title = include.disabled ? 'The "Not running" status lists closed sessions' : '';
  inputPart(el, '.ovp-show-archived').checked = prefs.showArchived;
  inputPart(el, '.ovp-show-archived').disabled = !closed;
  part(el, '.ovp-archived-check').classList.toggle('disabled', !closed);
}

function setChoice(select: HTMLSelectElement, value: string, on: boolean): void {
  select.value = value;
  select.classList.toggle('is-on', on);
}

/** Filter, as the page applies it. */
function syncFilters(el: HTMLElement, inProject: boolean): void {
  const applied = outer.overviewAppliedPrefs();
  const f = applied.filters;
  setChoice(selectPart(el, '.ovp-status'), f.status, f.status !== 'all');
  setChoice(selectPart(el, '.ovp-pinned'), f.pinned, f.pinned !== 'all');
  setChoice(selectPart(el, '.ovp-period'), f.period, f.period !== 'any');
  own.syncOverviewClis(f.clis);
  own.syncOverviewPlaces(f.place, inProject);
  const agent = el.querySelector<HTMLSelectElement>('.ovp-agent');
  if (agent) setChoice(agent, f.agent ?? '', !!f.agent);
  present(el.querySelector<HTMLButtonElement>('.ovp-reset-filters'), '.ovp-reset-filters').disabled = !outer.overviewFiltersActive(applied);
}

/** Group: how groups look only matters with groups; axis and fit only for carousels. */
function syncGroup(el: HTMLElement, g: OverviewPrefs['group']): void {
  const grouped = g.by !== 'none';
  const carousels = grouped && g.display === 'carousels';
  selectPart(el, '.ovp-group').value = g.by;
  const segValue: Record<string, string> = { display: g.display, axis: g.axis, fit: g.fit ? 'fit' : 'scroll' };
  for (const seg of el.querySelectorAll<HTMLElement>('.ovp-seg')) {
    const key = String(seg.dataset.pref);
    seg.hidden = key === 'display' ? !grouped : !carousels;
    for (const button of seg.querySelectorAll<HTMLElement>('button')) setPressed(button, button.dataset.value === segValue[key]);
  }
}

/** A card size slider, with its number; off when the layout sets that size itself. */
function syncSlider(slider: HTMLInputElement, value: number, used: boolean): void {
  if (activeElementInPage() !== slider) {
    slider.value = String(value);
    part(present(slider.parentElement, 'slider field'), 'output').textContent = `${value} px`;
  }
  slider.disabled = !used;
  present(slider.closest('.ovp-field'), 'slider field').classList.toggle('disabled', !used);
  slider.title = used ? '' : 'This layout sizes the cards to the page';
}

/** Layout: the numbers each layout uses; a card size the layout sets itself is switched off. */
function syncLayout(el: HTMLElement, prefs: OverviewPrefs): void {
  const l = prefs.layout;
  const carousels = prefs.group.by !== 'none' && prefs.group.display === 'carousels';
  selectPart(el, '.ovp-layout').value = l.mode;
  setValue(inputPart(el, '.ovp-cols'), l.cols);
  setValue(inputPart(el, '.ovp-rows'), l.rows);
  part(el, '.ovp-cols-field').hidden = !['grid-fit', 'grid-down'].includes(l.mode);
  part(el, '.ovp-rows-field').hidden = !['grid-fit', 'grid-across'].includes(l.mode);
  syncSlider(inputPart(el, '.ovp-card-width'), l.cardWidth, carousels || ['grid-across', 'columns'].includes(l.mode));
  syncSlider(inputPart(el, '.ovp-card-height'), l.cardHeight, carousels || ['grid-down', 'rows'].includes(l.mode));
}

/** Every control of the panel drawn in `el`, then the results bar. */
export function syncOverviewControls(el: HTMLElement): void {
  const prefs = outer.ensureOverviewPrefs();
  syncSearch(el, prefs);
  syncSessions(el, prefs);
  // In a project's Cards there is no project to filter, group or sort by.
  const inProject = inProjectScope();
  syncFilters(el, inProject);
  // Sort.
  selectPart(el, '.ovp-sort').value = prefs.sort.by;
  setPressed(part(el, '.ovp-dir'), prefs.sort.dir === 'asc');
  syncGroup(el, prefs.group);
  syncLayout(el, prefs);
  own.syncOverviewResults();
}

/** The CLI boxes (OverviewPanel draws them from overviewCliChoices), ticked as the filter says. */
export function syncOverviewClis(chosen: string[]): void {
  const box = part(present(ovPanel.el, 'panel'), '.ovp-clis');
  for (const input of box.querySelectorAll<HTMLInputElement>('input')) input.checked = chosen.includes(input.value);
}

/** The Place select (OverviewPanel draws its options from overviewPlaceChoices), set to the place chosen. */
export function syncOverviewPlaces(place: OverviewPlace | undefined, inProject = false): void {
  const panel = present(ovPanel.el, 'panel');
  const select = present(panel.querySelector<HTMLSelectElement>('.ovp-place'), '.ovp-place');
  const { folders } = own.overviewPlaceChoices(place);
  // A project in one folder has no folder to choose between.
  const field = part(panel, '.ovp-place-field');
  field.hidden = inProject && folders.length < 2 && !place;
  part(field, 'span').textContent = inProject ? 'Folder' : 'Place';
  select.value = own.overviewPlaceValue(place);
  select.classList.toggle('is-on', !!place);
}
