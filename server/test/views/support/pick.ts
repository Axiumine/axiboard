// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a test takes from a list, said to be there instead of asserted.
import { present } from '../../../../src/common/present';
import type { ViewDefinition } from '../../../src/ui/contract';
import type { Rendered } from '../../support/render-view';

export const viewIn = (views: readonly ViewDefinition[], id: string): ViewDefinition =>
  present(
    views.find((one) => one.id === id),
    id,
  );

export const at = <T>(list: readonly T[], index: number): T => present(list.at(index), `item ${index}`);

/** Shift and a letter, as a terminal sends it: the harness writes the capital, which no binding reads. */
export const shifted = (screen: Rendered, letter: string): Promise<void> => screen.run(() => screen.setup.mockInput.pressKey(letter, { shift: true }));

export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
