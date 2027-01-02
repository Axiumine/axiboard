// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs of Settings › CLIs › Other CLIs (src/main/other-clis.ts), kept in the page so that a menu can be built
// without waiting. With none, no menu speaks of them.
import type { SavedCli } from '../../common/other-clis';
import { ObservableValue } from './observable';

export const otherClis = new ObservableValue<readonly SavedCli[]>([]);

/** Read the list, now and each time it changes. A read that fails keeps the one there is. */
export function followOtherClis(): void {
  const read = (): void => {
    window.api
      .getOtherClis()
      .then((list) => {
        otherClis.set(list);
      })
      .catch(() => {});
  };
  read();
  window.api.onOtherClisChanged(read);
}
