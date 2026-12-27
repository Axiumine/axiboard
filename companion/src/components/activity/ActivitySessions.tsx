// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { sessionRow } from '@/activity/model';
import type { Project } from '@/projects/model';
import type { ActivityOverview } from '@axiboard/shared/activity-types';
import { Section } from '../project/Section';
import { ActivityTimeline } from './ActivityTimeline';
import { Empty, Line, Note } from './ActivityParts';

/**
 * The Sessions view: the sessions of the period, the latest first (the computer sends a hundred at most), each opening its timeline.
 * `openId` is the session whose timeline is open (kept by the tab, so a refresh leaves it where it was).
 */
export function ActivitySessionsView({ project, overview, openId, onOpen }: { project: Project; overview: ActivityOverview; openId: string | null; onOpen: (sessionId: string | null) => void }) {
  const hasCost = overview.settings.cost;
  if (openId) {
    const session = overview.sessions.find(({ sessionId }) => sessionId === openId) ?? null;
    return <ActivityTimeline project={project} session={session} hasCost={hasCost} onBack={() => onOpen(null)} />;
  }
  return (
    <Section title="Sessions">
      {overview.sessions.length ? (
        overview.sessions.map((session) => {
          const { key, title, detail, cost } = sessionRow(session, hasCost);
          return <Line key={key} title={title} detail={detail} trailing={cost ?? undefined} onPress={() => onOpen(session.sessionId)} />;
        })
      ) : (
        <Empty>No session did anything in this period.</Empty>
      )}
      {overview.sessions.length >= 100 ? <Note>The latest hundred sessions of the period.</Note> : null}
    </Section>
  );
}
