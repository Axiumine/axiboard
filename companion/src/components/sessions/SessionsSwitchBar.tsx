// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { askToStop } from '@/components/SearchStopBar';
import { SegmentedControl, type SessionsSegment } from '@/components/session/SessionHeader';
import { useAreaWidth } from '@/layout/size';
import { projectSessions } from '@/projects/model';
import { useProject } from '@/projects/queries';
import { isLive } from '@/sessions/search-stop';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { Tool } from './ListControls';

/** Under this width the switch is icons alone, or the bar would have no room for the rest. */
const ROOM_FOR_LABELS = 600;

/**
 * The bar of a project's Sessions tab, the same place in its three views, as on
 * the desktop: Chat | Terminal | Cards first (no Chat for a plain terminal),
 * then what the view adds, and last Stop for what runs in the project.
 */
export function SessionsSwitchBar({ projectId, value, plain, waiting = false, only, onChange, children }: {
  projectId: string;
  value: SessionsSegment;
  /** No session was opened here yet: Cards is all there is. */
  only?: boolean;
  /** A plain terminal session has no chat. */
  plain: boolean;
  waiting?: boolean;
  onChange: (next: SessionsSegment) => void;
  children?: ReactNode;
}) {
  const width = useAreaWidth();
  const { project } = useProject(projectId);
  const live = useConnection((s) => s.live);
  const running = project ? projectSessions(project).filter((s) => isLive(live[s.sessionId])) : [];
  return (
    <View style={styles.bar}>
      <SegmentedControl<SessionsSegment>
        tab={value}
        onChange={onChange}
        waiting={waiting}
        keys={only ? ['cards'] : plain ? ['terminal', 'cards'] : ['chat', 'terminal', 'cards']}
        compact
        iconsOnly={width < ROOM_FOR_LABELS}
      />
      <View style={styles.rest}>{children}</View>
      {running.length ? (
        <Tool
          icon="stop-circle-outline"
          label={width < ROOM_FOR_LABELS ? String(running.length) : `Stop ${running.length} running`}
          a11y={`Stop ${running.length} running`}
          danger
          onPress={() => askToStop(running, '', `in ${project?.name}`)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rest: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bar: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: 6,
    backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
});
