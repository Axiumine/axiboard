// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useSessionAgents } from '@/agents/queries';
import { hasCommandCatalog, useCommandCatalog, useCommandCatalogClis } from '@/catalog/queries';
import type { Session } from '@/sessions/model';
import { applyMention, isMentionEntry, mentionSuggestions, typedMention } from '@axiboard/shared/agent-mentions';
import { AGENT_CLIS } from '@axiboard/shared/agent-profile';
import { insertionFor, suggestionsFor, typedCommand, type CommandDoc } from '@axiboard/shared/command-catalog-model';
import { colors, spacing } from '@/theme';

type SessionOfField = Pick<Session, 'type' | 'runtime'> | null | undefined;

/** There are some two hundred ready agents: the rest come as their name is typed. */
const MOST_AGENTS = 40;

/** The agents that complete an `@` at the end of the text, in any CLI's session. */
function useMentions(sessionId: string, session: SessionOfField, text: string): CommandDoc[] {
  const naming = session?.type !== 'terminal' && typedMention(text) !== null;
  const agents = useSessionAgents(sessionId, naming);
  const cli = AGENT_CLIS.find((one) => one === session?.runtime) ?? 'claude';
  return useMemo(() => (naming ? mentionSuggestions(agents, text, cli).slice(0, MOST_AGENTS) : []), [naming, agents, text, cli]);
}

/** The commands that complete the text while it holds only one being typed. */
function useCommands(sessionId: string, session: SessionOfField, text: string): CommandDoc[] {
  const clis = useCommandCatalogClis();
  const typing = hasCommandCatalog(clis, session) && session?.type !== 'terminal' && !!typedCommand(text);
  // Asked once, when a command is first typed; kept half a minute.
  const { data: catalog } = useCommandCatalog(sessionId, { enabled: typing, runtime: session?.runtime || 'claude' });
  return useMemo(() => (typing && catalog ? suggestionsFor(catalog, text, { limit: Infinity }) : []), [typing, catalog, text]);
}

/** The field's text once an entry is picked: an agent completes its mention and leaves what was written before it. */
const picked = (entry: CommandDoc, text: string): string | null => (isMentionEntry(entry) ? applyMention(text, entry.command) : (insertionFor(entry, { target: 'agent' })?.text ?? null));

/**
 * Above a composer's field: the agents that complete an `@` being typed, and,
 * while the field holds only a command being typed (`/comp`, `$dep` for a Codex
 * skill, `@rev` for an OpenCode one), the commands of the session's CLI that
 * complete it, all of them while only the first character is there, as on the
 * desktop. A tap puts it and a space in the field, ready for what follows.
 * Nothing in a plain terminal, or for a computer that has neither.
 */
export function CommandSuggestions({ sessionId, session, text, onPick }: { sessionId: string; session: SessionOfField; text: string; onPick: (text: string) => void }) {
  const mentions = useMentions(sessionId, session, text);
  const commands = useCommands(sessionId, session, text);
  const items = [...mentions, ...commands];
  if (!items.length) return null;
  return (
    <FlatList
      // Another text, another list: it starts from its best match.
      key={text}
      data={items}
      keyExtractor={(entry) => entry.id}
      renderItem={({ item }) => <Suggestion entry={item} next={picked(item, text)} onPick={onPick} />}
      style={styles.list}
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
      accessibilityRole="menu"
      accessibilityLabel={mentions.length ? 'Matching agents' : 'Matching commands'}
    />
  );
}

function Suggestion({ entry, next, onPick }: { entry: CommandDoc; next: string | null; onPick: (text: string) => void }) {
  return (
    <Pressable
      onPress={() => {
        if (next !== null) onPick(next);
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="menuitem"
      accessibilityLabel={`${entry.command}${entry.inputArgs ? ` ${entry.inputArgs}` : ''}. ${entry.description}`}
    >
      <View style={styles.top}>
        <Text style={styles.command} numberOfLines={1}>
          {entry.command}
        </Text>
        {entry.inputArgs ? (
          <Text style={styles.args} numberOfLines={1}>
            {entry.inputArgs}
          </Text>
        ) : null}
      </View>
      <Text style={styles.desc} numberOfLines={1}>
        {entry.description}
      </Text>
    </Pressable>
  );
}

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

const styles = StyleSheet.create({
  list: { marginHorizontal: spacing.sm, marginTop: spacing.sm, borderRadius: 10, backgroundColor: colors.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden', maxHeight: 270, flexGrow: 0 },
  row: { paddingHorizontal: spacing.md, paddingVertical: 8, gap: 2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surface },
  top: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  command: { color: colors.text, fontFamily: mono, fontSize: 15, flexShrink: 0, maxWidth: '70%' },
  args: { color: colors.textFaint, fontFamily: mono, fontSize: 12, flexShrink: 1 },
  desc: { color: colors.textDim, fontSize: 13 },
});
