// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { COMPUTER_LICENSES } from './computer-licenses.generated';
import { LICENSES as PHONE_LICENSES } from './licenses.generated';
import { INSPIRED_BY_ENTRY, type LicenseEntry } from './model';

// The app and its shared modules first, then every package by name.
const [app, shared, ...packages] = PHONE_LICENSES;

export const LICENSES: readonly LicenseEntry[] = [app, shared, INSPIRED_BY_ENTRY, ...[...packages, ...COMPUTER_LICENSES].sort((a, b) => a.name.localeCompare(b.name))];
