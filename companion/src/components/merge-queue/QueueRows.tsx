// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { senderName, sinceText } from '@/merge-queue/model';
import { useOpenSession } from '@/projects/open-session';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import type { QueueItem } from '@axiboard/shared/remote/dto-merge-queue';

/** Who sent an entry and since when; a known session opens with a tap. */
export function SentBy({ item, project, now }: { item: QueueItem; project: Project; now: number }) {
  const openSession = useOpenSession();
  const { sessionId } = item;
  const name = senderName(item, project);
  const since = sinceText(item, now);
  return (
    <View style={styles.sent}>
      {sessionId ? (
        <Pressable onPress={() => openSession(sessionId)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Show the session ${name}`}>
          <Text style={styles.link}>{name}</Text>
        </Pressable>
      ) : (
        <Text style={styles.meta}>{name}</Text>
      )}
      {since ? <Text style={styles.meta}>{since}</Text> : null}
    </View>
  );
}

type RowsProps = {
  items: readonly QueueItem[];
  project: Project;
  now: number;
  /** A note under an entry, when it has one. */
  note?: (item: QueueItem) => string | null;
  /** Takes an entry out of the queue; left out where that makes no sense. */
  withdraw?: (entryId: string) => void;
  busy?: boolean;
};

/** The commits of the queue that are not rejected. */
export function QueueRows({ items, project, now, note, withdraw, busy }: RowsProps) {
  return (
    <>
      {items.map((item) => {
        const text = note?.(item);
        return (
          <View key={item.id} style={styles.row}>
            <Text style={styles.title}>{item.title}</Text>
            <SentBy item={item} project={project} now={now} />
            {text ? <Text style={styles.meta}>{text}</Text> : null}
            {withdraw ? (
              <View style={styles.buttons}>
                <FactoryButton label="Withdraw" accessibilityLabel={`Withdraw ${item.title}`} disabled={busy} onPress={() => withdraw(item.id)} />
              </View>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: spacing.sm, gap: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  title: { color: colors.text, fontSize: 15 },
  sent: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  link: { color: colors.accent, fontSize: 13 },
  meta: { color: colors.textFaint, fontSize: 12 },
  buttons: { flexDirection: 'row' },
});
