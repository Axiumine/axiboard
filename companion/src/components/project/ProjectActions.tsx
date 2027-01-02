// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Sheet, type SheetOption } from '@/components/Sheet';
import { useProjectVcs } from '@/git/vcs';
import { openNote } from '@/notes/panel';
import { askEdit } from '@/overview/edit/open-edits';
import { exportPlan } from '@/projects/export-plan';
import { stopAllInProject, toggleProjectDone } from '@/projects/flows';
import { projectMenu, type ProjectMenuAction } from '@/projects/menu';
import type { Project } from '@/projects/model';
import { act } from '@/projects/queries';
import { useCapability } from '@/store/connection';
import { openWindow, useCanOpenWindows } from '@/windows/open';
import { queryClient } from '@/remote/query';
import type { Rename, Run } from './actions';
import { RemoveProjectPrompt } from './RemoveProjectPrompt';
import { RenamePrompt } from './RenamePrompt';
import { SnoozeSheet } from './SnoozeSheet';

/** Call the computer, say so when it failed, and read the projects again: the list and the project page both show them. */
const run: Run = async (method, params, after) => {
  try {
    await act(method, params);
    after?.();
  } catch (err: any) {
    Alert.alert('That did not work', err?.message || String(err));
  }
  queryClient.invalidateQueries({ queryKey: ['project-tree'] });
};

/**
 * A project's actions (projectMenu) and the prompts they lead to: the sheet
 * the ⋯ of the project page opens, and a long press on the project in the
 * Projects list.
 */
export function ProjectActions({
  project,
  now,
  onClose,
  onSettings,
  onOverview,
  onRemoved,
}: {
  /** The project whose actions show; null hides them. */
  project: Project | null;
  now: number;
  onClose: () => void;
  /** Settings. Without it the project page opens on its Settings tab. */
  onSettings?: () => void;
  /** Shows the Overview, which is about to be edited. Without it the project page opens on it. */
  onOverview?: () => void;
  /** Runs once Remove project… has removed it. */
  onRemoved?: () => void;
}) {
  // The project last shown: rename, snooze and remove ask once the sheet has closed.
  const [target, setTarget] = useState(project);
  if (project && project !== target) setTarget(project);
  const [snoozing, setSnoozing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [rename, setRename] = useState<Rename | null>(null);
  const canRunTasks = useCapability('start-task');
  const canStartSquad = useCapability('start-squad');
  const canRemoveIcon = useCapability('remove-project-icon');
  const canEditOverview = useCapability('save-overview-layout');
  const [exporting, setExporting] = useState(false);
  const canInit = useCapability('init-project-folder-git');
  const vcs = useProjectVcs(target?.id);
  const canOpenWindows = useCanOpenWindows();
  if (!target) return null;

  const handlers: Record<ProjectMenuAction, () => void> = {
    'new-session': () => router.push({ pathname: '/new', params: { target: `p:${target.id}` } }),
    rename: () => setRename({ kind: 'project', id: target.id, name: target.name }),
    'new-track': () => setRename({ kind: 'new-track', id: target.id, name: '' }),
    'new-squad': () => router.push({ pathname: '/new-squad', params: { projectId: target.id } }),
    note: () => {
      openNote(target.id);
    },
    tasks: () => router.push({ pathname: '/tasks', params: { projectId: target.id } }),
    'attach-folder': () => router.push({ pathname: '/folders', params: { projectId: target.id } }),
    star: () => run('update-project', [target.id, { starred: !target.starred }]),
    wake: () => run('update-project', [target.id, { snoozedUntil: null }]),
    snooze: () => setSnoozing(true),
    // As on the desktop: marking done asks about running work, schedules and worktrees first.
    done: () => {
      toggleProjectDone(target);
    },
    'stop-all': () => {
      stopAllInProject(target);
    },
    'export-plan': () => setExporting(true),
    'remove-icon': () =>
      Alert.alert('Remove icon', `${target.name} shows its initials again.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            run('remove-project-icon', [target.id]);
          },
        },
      ]),
    'edit-overview': () => {
      askEdit(target.id);
      if (onOverview) onOverview();
      else router.push({ pathname: '/project/[id]', params: { id: target.id, tab: 'overview' } });
    },
    settings: onSettings ?? (() => router.push({ pathname: '/project/[id]', params: { id: target.id, tab: 'settings' } })),
    remove: () => setRemoving(true),
  };
  const options: SheetOption[] = projectMenu(target, now, canEditOverview)
    .filter(({ action }) => (action !== 'tasks' || canRunTasks) && (action !== 'new-squad' || canStartSquad))
    .filter(({ action }) => action !== 'remove-icon' || (canRemoveIcon && !!target.icon))
    .map(({ action, label, destructive }) => ({ label, destructive, onPress: handlers[action] }));
  // As the desktop's menu: a project with no Git repository has no Git tab, so git init is offered here.
  if (canInit && !vcs.git) {
    options.push({
      label: 'Initialize Git in the project folder',
      onPress: () => {
        run('init-project-folder-git', [target.id], () => {
          queryClient.invalidateQueries({ queryKey: ['project-vcs', target.id] });
        });
      },
    });
  }

  const inWindow = canOpenWindows ? [{ label: 'Open in new window', onPress: () => void openWindow({ kind: 'project', projectId: target.id, tab: 'overview' }, target.name) }] : [];
  return (
    <>
      <Sheet visible={!!project} title={target.name} options={[...inWindow, ...options]} onClose={onClose} />
      <SnoozeSheet project={target} visible={snoozing} onClose={() => setSnoozing(false)} onSnooze={(snoozedUntil) => void run('update-project', [target.id, { snoozedUntil }])} />
      <Sheet
        visible={exporting}
        title="Export plan as Markdown"
        options={[
          {
            label: 'Save on this device',
            hint: 'plan-tracker.md, todos.md',
            onPress: () => {
              exportPlan(target, 'save');
            },
          },
          {
            label: 'Share the plan…',
            hint: 'plan-tracker.md',
            onPress: () => {
              exportPlan(target, 'plan-tracker.md');
            },
          },
          {
            label: 'Share the todos…',
            hint: 'todos.md',
            onPress: () => {
              exportPlan(target, 'todos.md');
            },
          },
        ]}
        onClose={() => setExporting(false)}
      />
      <RemoveProjectPrompt project={target} visible={removing} onClose={() => setRemoving(false)} after={onRemoved} />
      <RenamePrompt rename={rename} run={run} onClose={() => setRename(null)} />
    </>
  );
}
