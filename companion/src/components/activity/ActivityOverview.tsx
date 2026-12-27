// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { COST_NOTE, totalsOf, usageRow, weekRow, weekShares, type PickedSignal } from '@/activity/model';
import { useMemoryUpdates } from '@/activity/queries';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { formatSize, percent, times, toolLabel } from '@axiboard/shared/activity-text';
import type { ActivityOverview as Overview } from '@axiboard/shared/activity-types';
import { Section } from '../project/Section';
import { ActivityMemoryUpdates } from './ActivityMemory';
import { ActivityReview } from './ActivityReview';
import { Bar, Empty, Line, Note, StatGrid } from './ActivityParts';

const SHOWN = 8;

/** The first of a list, and the rest behind a line that says how many there are. */
function Shorter<T>({ items, render }: { items: readonly T[]; render: (item: T) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <>
      {shown.map(render)}
      {items.length > SHOWN ? (
        <Pressable onPress={() => setAll(!all)} style={styles.more} accessibilityRole="button">
          <Text style={styles.moreText}>{all ? 'Show less' : `Show all ${items.length}`}</Text>
        </Pressable>
      ) : null}
    </>
  );
}

/** What the model and the week cost, and the note that says what that is. */
function Costs({ overview }: { overview: Overview }) {
  const shares = weekShares(overview.weeks);
  return (
    <Section title="Tokens and cost">
      {overview.usage.length ? (
        <Shorter
          items={overview.usage}
          render={(row) => {
            const { key, title, detail, cost } = usageRow(row);
            return <Line key={key} title={title} detail={detail} trailing={cost} />;
          }}
        />
      ) : (
        <Empty>No tokens were read in this period.</Empty>
      )}
      {overview.weeks.length ? (
        <View style={styles.weeks}>
          <Text style={styles.sub}>By week</Text>
          {overview.weeks.map((week, index) => {
            const { key, title, detail, cost } = weekRow(week);
            return (
              <View key={key}>
                <Line title={title} detail={detail} trailing={cost} />
                <Bar share={shares[index] ?? 0} />
              </View>
            );
          })}
        </View>
      ) : null}
      <Note>{COST_NOTE}</Note>
    </Section>
  );
}

/** What a tool's line says under its name: the calls that failed, and how much it gave back when the computer keeps that. */
function toolDetail({ count, errors, outputChars }: Overview['tools'][number]): string | undefined {
  const facts = [errors ? `${times(errors, 'error')} (${percent(errors, count)})` : '', outputChars === undefined ? '' : `${formatSize(outputChars)} of output`];
  return facts.filter(Boolean).join(' · ') || undefined;
}

/** The tools used most, with how many calls failed. */
function Tools({ overview }: { overview: Overview }) {
  return (
    <Section title="Tools used most">
      {overview.tools.length ? (
        <Shorter
          items={overview.tools}
          render={(one) => {
            const { tool, count, errors } = one;
            return <Line key={tool} title={toolLabel(tool)} detail={toolDetail(one)} trailing={count.toLocaleString('en-US')} danger={errors > 0 && errors * 2 >= count} />;
          }}
        />
      ) : (
        <Empty>No tool was used in this period.</Empty>
      )}
    </Section>
  );
}

/** The commands that come back: run more than once, in one session or in several. */
function Commands({ overview }: { overview: Overview }) {
  if (!overview.commands.length) return null;
  return (
    <Section title="Commands that come back">
      <Shorter items={overview.commands} render={({ target, count, errors, sessions }) => <Line key={target} title={target} mono detail={`${times(count, 'time')} in ${times(sessions, 'session')}${errors ? `, ${errors} failed` : ''}`} />} />
    </Section>
  );
}

/** The Overview view: the totals of the period, the signals and reviews, the tokens and cost, the tools and the commands that come back. */
export function ActivityOverviewView({ project, overview, onSignal }: { project: Project; overview: Overview; onSignal: (signal: PickedSignal) => void }) {
  const { settings } = overview;
  const memoryUpdates = useMemoryUpdates();
  return (
    <>
      <Section title="Totals">
        <StatGrid stats={totalsOf(overview)} />
      </Section>
      {settings.review ? <ActivityReview project={project} overview={overview} onSignal={onSignal} /> : null}
      {settings.memory && memoryUpdates ? <ActivityMemoryUpdates project={project} /> : null}
      {settings.cost ? <Costs overview={overview} /> : null}
      <Tools overview={overview} />
      <Commands overview={overview} />
    </>
  );
}

const styles = StyleSheet.create({
  more: { paddingVertical: spacing.sm },
  moreText: { color: colors.accent, fontSize: 14 },
  weeks: { marginTop: spacing.md, gap: spacing.xs },
  sub: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
});
