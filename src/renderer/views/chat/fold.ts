// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folded blocks of the Chat (a tool's details, a group of tool calls, the
// thinking, a notice's detail, a plan to read): open by the user's choice, or
// because the search (chat-find.ts) went to a match inside one.
import { createContext, useContext, useState } from 'react';

/**
 * The blocks the search opened: id → how many times it asked (a block opens
 * again when the search comes back to it after the user closed it).
 */
export const ChatFindContext = createContext<ReadonlyMap<string, number>>(new Map());

/**
 * A folded block's open state: the user's choice, or open when the search
 * opened it (since that choice), else `fallback`. Returns it and the toggle.
 */
export function useFold(id: string | undefined, fallback = false): [boolean, () => void] {
  const opened = useContext(ChatFindContext);
  const token = (id && opened.get(id)) || 0;
  const [choice, setChoice] = useState<{ open: boolean; token: number } | null>(null);
  const open = choice && choice.token === token ? choice.open : (token > 0 || fallback);
  return [open, () => setChoice({ open: !open, token })];
}

/** The attributes of a folded block's element, which the search reads. */
export function foldAttributes(id: string | undefined, open: boolean): Record<string, string> {
  return id ? { 'data-find-block': id, 'data-find-open': String(open) } : {};
}
