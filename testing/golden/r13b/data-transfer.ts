// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The DataTransfer of the drags the Files tab's scenarios (files.fixtures.ts) play: jsdom has none.

/** What the drags of one scenario carry. */
export interface Transfer {
  data: Map<string, string>;
  types: string[];
}

/** The dataTransfer of one drag event; `init.types` says what it claims to carry. */
export function dataTransferOf(transfer: Transfer, init: { types?: unknown }): object {
  return {
    setData: (key: string, value: string) => {
      transfer.data.set(key, value);
      if (!transfer.types.includes(key)) transfer.types.push(key);
    },
    getData: (key: string) => transfer.data.get(key) ?? '',
    get types() {
      return init.types ?? transfer.types;
    },
    effectAllowed: 'none',
    dropEffect: 'none',
  };
}
