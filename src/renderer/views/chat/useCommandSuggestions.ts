// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands that complete `/comp` (`$dep` for a Codex skill, `@rev` for an
// OpenCode one) while the Chat's box holds only that: the catalog of the
// session's CLI and the rules the phone uses (command-catalog-model.ts). Off in
// Settings, Features: no catalog is read.
// `@` also completes the agents the session may call, in any CLI (useAgentMentions.ts).
import { useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { applyMention, isMentionEntry, mentionSuggestions, typedMention } from '../../../../shared/src/agent-mentions';
import { AGENT_CLIS } from '../../../../shared/src/agent-profile';
import { cleanText, suggestionsFor, typedCommand } from '../../../../shared/src/command-catalog-model';
import type { CatalogCli, CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { useFeatureSwitch } from '../../state/useFeatureSwitch';
import { setChatDraft } from './chat-drafts';
import { sessionRuntime } from './session-source';
import { useAgentMentions } from './useAgentMentions';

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
    return () => {
      live = false;
    };
  }, [sessionId, typing]);
  return read && read.sessionId === sessionId ? read.catalog : null;
}

const catalogCliOf = (sessionId: string): CatalogCli => AGENT_CLIS.find((one) => one === sessionRuntime(sessionId)) ?? 'claude';

/** The agents for the mention, then the CLI's own commands for what is typed: with OpenCode, its skills. */
function useFound(sessionId: string, text: string, on: boolean): CommandDoc[] {
  const typing = on && !!typedCommand(text);
  const mentioning = on && typedMention(text) !== null;
  const catalog = useCatalog(sessionId, typing);
  const agents = useAgentMentions(sessionId, mentioning);
  return useMemo(() => [...(mentioning ? mentionSuggestions(agents, text, catalogCliOf(sessionId)) : []), ...(typing ? suggestionsFor(catalog, text, { limit: Infinity }) : [])], [sessionId, mentioning, typing, agents, catalog, text]);
}

const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

/** Tab or Enter with no Shift: Shift+Enter is a new line and Shift+Tab moves back. */
const picks = (event: KeyboardEvent): boolean => (event.key === 'Tab' || event.key === 'Enter') && !event.shiftKey;

/** Ctrl, Cmd and Alt are shortcuts, and Shift with an arrow selects text: never the list's. */
const forTheField = (event: KeyboardEvent): boolean => event.ctrlKey || event.metaKey || event.altKey || (event.shiftKey && event.key in STEPS);

interface Held {
  key: string;
  index: number;
  dismissed: boolean;
}
const NOTHING_HELD: Held = { key: '', index: 0, dismissed: false };

/** The active option and an Escape, for one text of one session: any change forgets them. */
function useHeld(key: string): [Held, (change: Partial<Held>) => void] {
  const [held, setHeld] = useState(NOTHING_HELD);
  if (held !== NOTHING_HELD && held.key !== key) setHeld(NOTHING_HELD);
  const current = held.key === key ? held : NOTHING_HELD;
  return [current, (change) => setHeld({ ...current, ...change, key })];
}

export function useCommandSuggestions(sessionId: string, text: string, running: boolean) {
  const on = useFeatureSwitch('commandSuggestions');
  const [focused, setFocused] = useState(false);
  const [held, hold] = useHeld(`${sessionId}\n${text}`);
  const found = useFound(sessionId, text, on && running);
  const items = focused && !held.dismissed ? found : [];
  const active = held.index < items.length ? held.index : 0;

  // What the palette's Insert types for a command of the prompt: it and a space, never Enter. An agent completes the
  // mention, and leaves what was typed before it.
  const pick = (entry: CommandDoc): void => setChatDraft(sessionId, isMentionEntry(entry) ? applyMention(text, entry.command) : cleanText(`${entry.command} `));

  /** True when the key was the list's. */
  const onKeyDown = (event: KeyboardEvent): boolean => {
    const entry = items.at(active);
    if (!entry || event.nativeEvent.isComposing || forTheField(event)) return false;
    const step = STEPS[event.key];
    if (step) hold({ index: (active + step + items.length) % items.length });
    else if (event.key === 'Escape') hold({ dismissed: true });
    else if (picks(event)) pick(entry);
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  return { on, items, active, pick, onKeyDown, onFocus: () => setFocused(true), onBlur: () => setFocused(false) };
}
