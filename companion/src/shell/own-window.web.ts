// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Read once, as the page starts (own-window.ts): the main window's address changes as its screens do.
export const OWN_WINDOW: string | null = new URLSearchParams(window.location.search).get('window');
