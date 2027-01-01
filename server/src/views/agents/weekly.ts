// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The weekly limit of an agent as it is typed: spaces and commas between the digits are let through, empty is no limit.

/** null for what is no number of tokens. */
export function weeklyTokensOf(typed: string): number | null {
  const digits = typed.replaceAll(/[\s,]/g, '');
  return /^\d*$/.test(digits) ? Number(digits) : null;
}
