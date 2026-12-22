// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Previous and Next prompt of the chat on screen, for the command palette: set
// while a chat with "Prompt navigation" on is drawn (PromptNav.tsx).
export const promptSteps: { run: ((direction: -1 | 1) => void) | null } = { run: null };
