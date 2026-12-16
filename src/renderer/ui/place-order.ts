// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/**
 * The order of two items by the places they had in the last render: the ones that had a place keep their order, the
 * ones that had none go before them. `null` when neither had one (the caller's own order decides).
 */
export function placeOrder(aPlace: number | undefined, bPlace: number | undefined): number | null {
  if (aPlace !== undefined && bPlace !== undefined) return aPlace - bPlace;
  if (aPlace === undefined && bPlace !== undefined) return -1;
  if (aPlace !== undefined && bPlace === undefined) return 1;
  return null;
}
