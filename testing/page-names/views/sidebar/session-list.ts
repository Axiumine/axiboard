// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// SESSION_STATUS_FILTERS and SESSION_PIN_FILTERS of views/sidebar/session-list.ts as the page globals they were (made
// from SessionViewModel when first read), for the tests that drive a page by them (testing/page-names/README.md).
import { sessionListLazyConstants } from '../../../../src/renderer/views/sidebar/session-list';
import type { Target } from '../../publish';

/** Defines SESSION_STATUS_FILTERS and SESSION_PIN_FILTERS on `target`, made from SessionViewModel when first read. */
export function defineSessionListLazyGlobals(target: Target): void {
  for (const [name, make] of Object.entries(sessionListLazyConstants)) {
    let value: unknown;
    let made = false;
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get: () => {
        if (!made) {
          value = make();
          made = true;
        }
        return value;
      },
    });
  }
}
