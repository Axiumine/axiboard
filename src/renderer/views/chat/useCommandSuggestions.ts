// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands that complete `/comp` (`$dep` for a Codex skill, `@rev` for an
// OpenCode one) while the Chat's box holds only that: the catalog of the
// session's CLI and the rules the phone uses (command-catalog-model.ts). Off in
// Settings, Features: no catalog is read.
import { useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { cleanText, suggestionsFor, typedCommand } from '../../../../shared/src/command-catalog-model';
import type { CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { useFeatureSwitch } from '../../state/useFeatureSwitch';
import { setChatDraft } from './chat-drafts';
import { sessionRuntime } from './session-source';

/** The session's catalog, asked for when a command starts being typed. */
function useCatalog(sessionId: string, typing: boolean): CommandCatalog | null {
  const [read, setRead] = useState<{ sessionId: string; catalog: CommandCatalog } | null>(null);
  useEffect(() => {
    if (!typing) return undefined;
    let live = true;
    const load = async (): Promise<void> => {
      const catalog = await window.api.getCommandCatalog(sessionId, { runtime: sessionRuntime(sessionId) });
      if (live && catalog) setRead({ sessionId, catalog });
    };
    load().catch((err: unknown) => console.error('Could not read the commands:', err));
    return () => { live = false; };
  }, [sessionId, typing]);
  return read && read.sessionId === sessionId ? read.catalog : null;
}

const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

/** Tab, or Enter with no modifier of its own: Shift+Enter is a new line and Shift+Tab moves back. */
const picks = (event: KeyboardEvent): boolean => (event.key === 'Tab' || event.key === 'Enter') && !event.shiftKey;

export function useCommandSuggestions(sessionId: string, text: string, running: boolean) {
  const on = useFeatureSwitch('commandSuggestions');
  const typing = on && running && !!typedCommand(text);
  const catalog = useCatalog(sessionId, typing);
  const [focused, setFocused] = useState(false);
  // The active option and an Escape hold for the text they were made on.
  const [at, setAt] = useState({ text: '', index: 0 });
  const [dismissed, setDismissed] = useState<string | null>(null);
  const found = useMemo(() => (typing ? suggestionsFor(catalog, text, { limit: Infinity }) : []), [typing, catalog, text]);
  const items = focused && dismissed !== text ? found : [];
  const active = at.text === text && at.index < items.length ? at.index : 0;

  // What the palette's Insert types for a command of the prompt: it and a space, never Enter.
  const pick = (entry: CommandDoc): void => setChatDraft(sessionId, cleanText(`${entry.command} `));

  /** True when the key was the list's. */
  const onKeyDown = (event: KeyboardEvent): boolean => {
    const entry = items.at(active);
    if (!entry || event.nativeEvent.isComposing) return false;
    const step = STEPS[event.key];
    if (step) setAt({ text, index: (active + step + items.length) % items.length });
    else if (event.key === 'Escape') setDismissed(text);
    else if (picks(event)) pick(entry);
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  return { items, active, pick, onKeyDown, onFocus: () => setFocused(true), onBlur: () => setFocused(false) };
}
