// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What tells one plan from another: its file name, with its folder for a plan
// of another Claude account, where a file of the same name may be.
export const planKey = (plan: { filename: string; dir?: string }): string => (plan.dir ? `${plan.dir}/${plan.filename}` : plan.filename);
