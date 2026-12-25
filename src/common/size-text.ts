// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The size of a model, as a person reads it: whole megabytes, or gigabytes with one digit.

const unitText = (unit: string, digits: number): Intl.NumberFormat => new Intl.NumberFormat('en', { style: 'unit', unit, maximumFractionDigits: digits });
const IN_MB = unitText('megabyte', 0);
const IN_GB = unitText('gigabyte', 1);

/** '740 MB', '2.2 GB'. */
export const sizeText = (bytes: number): string => (bytes < 1e9 ? IN_MB.format(bytes / 1e6) : IN_GB.format(bytes / 1e9));
