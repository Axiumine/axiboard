// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screens visual.spec.ts compares with their pictures, by name. test/visual-pictures.test.js checks that each has
// its picture, so that a screen added here without one is found long before the release that would stop on it.

export const PICTURES = ['sessions', 'projects', 'global-settings', 'global-settings-editor'] as const;

export type Picture = (typeof PICTURES)[number];
