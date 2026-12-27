// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small steps over the Overview panel's markup (panel.ts): a part of it by selector, and what its fields tell.
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { present } from '../../../common/present';

/** A CLI's name, or the value itself for one the model has no name of. */
function cliLabel(cli: string): string {
  const labels: Partial<Record<string, string>> = SessionViewModel.CLI_LABELS;
  return labels[cli] || cli;
}

/** A part of the panel that its markup (OverviewPanel) draws. */
const part = (root: Element, selector: string): HTMLElement => present(root.querySelector<HTMLElement>(selector), selector);
/** A field of the panel that its markup draws. */
const inputPart = (root: Element, selector: string): HTMLInputElement => present(root.querySelector<HTMLInputElement>(selector), selector);
/** A list of the panel that its markup draws. */
const selectPart = (root: Element, selector: string): HTMLSelectElement => present(root.querySelector<HTMLSelectElement>(selector), selector);
/** `run` with what a list or a number field holds, each time the user changes it. */
function onValue(field: HTMLInputElement | HTMLSelectElement, run: (value: string) => void): void {
  field.addEventListener('change', () => run(field.value));
}
/** `run` with whether a box is ticked, each time the user changes it. */
function onChecked(box: HTMLInputElement, run: (checked: boolean) => void): void {
  box.addEventListener('change', () => run(box.checked));
}

export { cliLabel, inputPart, onChecked, onValue, part, selectPart };
