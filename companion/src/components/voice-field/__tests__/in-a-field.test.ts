// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, expect, it } from '@jest/globals';

import { isInAField } from '../in-a-field.web';

const page = (activeElement: { matches: (names: string) => boolean } | null) => {
  (globalThis as { document?: unknown }).document = { activeElement };
};
afterEach(() => {
  delete (globalThis as { document?: unknown }).document;
});

it('knows on a computer whether a field, an editor or nothing has the keys', () => {
  page({ matches: (names) => names.split(', ').includes('iframe') });
  expect(isInAField()).toBe(true);
  page({ matches: () => false });
  expect(isInAField()).toBe(false);
  page(null);
  expect(isInAField()).toBe(false);
});
