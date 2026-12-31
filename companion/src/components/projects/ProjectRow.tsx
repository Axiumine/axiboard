// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ProjectListRow } from '@/components/projects/ListRows';
import { projectRowStats, projectSessions, rollupState, type Project } from '@/projects/model';
import { useProjectPlan } from '@/projects/queries';
import { relativeTime } from '@/sessions/model';
import { isLive } from '@/sessions/search-stop';
import { useConnection } from '@/store/connection';
import { projectSnoozed, snoozeWakeDescription } from '@axiboard/shared/snooze';

/** A project row with what it needs read: its plan's numbers, its state and running sessions. */
export function ProjectRow({
  project,
  open,
  now,
  onToggle,
  onOpen,
  onLongPress,
  onNewSession,
  onPickIcon,
  onLeaveOut,
  handle,
}: {
  project: Project;
  open: boolean;
  now: number;
  onToggle: () => void;
  onOpen: (project: Project) => void;
  onLongPress: (project: Project) => void;
  onNewSession: () => void;
  onPickIcon?: () => void;
  onLeaveOut?: () => void;
  handle?: boolean;
}) {
  const live = useConnection((s) => s.live);
  const notices = useConnection((s) => s.notices);
  const planQuery = useProjectPlan(project.id);
  const plan = planQuery.data && !planQuery.data.error ? planQuery.data : planQuery.isError || planQuery.data?.error ? null : undefined;
  const sessions = projectSessions(project);
  const snoozed = projectSnoozed(project, now);
  const tail = snoozed && project.snoozedUntil ? `snoozed until ${snoozeWakeDescription(project.snoozedUntil)}` : relativeTime(project.lastActivity || project.modified);
  return (
    <ProjectListRow
      project={project}
      open={open}
      dim={snoozed || project.status === 'done'}
      state={rollupState(sessions, live, notices)}
      running={sessions.filter((s) => isLive(live[s.sessionId])).length}
      stats={projectRowStats(project, plan)}
      tail={tail}
      onToggle={onToggle}
      onOpen={() => onOpen(project)}
      onLongPress={() => onLongPress(project)}
      onNewSession={onNewSession}
      onPickIcon={onPickIcon}
      onLeaveOut={onLeaveOut}
      handle={handle}
    />
  );
}
