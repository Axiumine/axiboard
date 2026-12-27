// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';

import { Code, formStyles, Hint, PrimaryButton, SwitchRow } from '@/components/form';
import { useConnection } from '@/store/connection';
import { plural, shortPath, worktreeLabel, type RemoveResult } from '@/worktrees/model';
import { ask, HOOK_TIMEOUT_MS, reloadWorktrees, setNotice, SLOW_TIMEOUT_MS, useProjectWorktrees, useRunningByWorktree } from '@/worktrees/queries';
import { keptFor, pickedNotes, pickedRows, removeMany, setPicked, setRemoving, usePicked, useWorktreeRemovals, type Ticks } from '@/worktrees/selection';

/**
 * Remove the worktrees ticked in the tab: every one is listed by name first. As for one alone, those locked or with
 * uncommitted changes go only when turned on so; a failure keeps that one and the others go on.
 */
export default function RemoveManyWorktreesScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const online = useConnection((s) => s.status.state === 'online');
  const listing = useProjectWorktrees(projectId);
  const running = useRunningByWorktree(listing.data?.repositories);
  const rows = pickedRows(listing.data?.repositories, usePicked(projectId));
  const [ticks, setTicks] = useState<Ticks>({ unlock: false, force: false, deleteBranch: false });
  const progress = useWorktreeRemovals((s) => s.byProject[projectId] ?? null);
  const navigation = useNavigation();
  const homeDir = listing.data?.homeDir || '';
  const preRemove = listing.data?.settings.preRemoveCmd;
  const count = rows.filter(({ wt }) => !keptFor(wt, ticks)).length;
  const sessions = rows.reduce((n, { wt }) => n + (running.get(wt.path)?.length ?? 0), 0);
  const tick = (key: keyof Ticks) => (on: boolean) => setTicks({ ...ticks, [key]: on });

  const submit = async () => {
    // One removal at a time in a project, also from a confirmation opened again.
    if (useWorktreeRemovals.getState().byProject[projectId]) return;
    setRemoving(projectId, 'Removing…');
    try {
      const outcome = await removeMany(
        rows,
        ticks,
        (path, opts) => ask<RemoveResult>('worktree-remove', [projectId, path, opts], preRemove ? HOOK_TIMEOUT_MS : SLOW_TIMEOUT_MS),
        ({ wt }) => setRemoving(projectId, `Removing ${worktreeLabel(wt)}…`),
      );
      setNotice(projectId, outcome);
      setPicked(projectId, null);
      // Left meanwhile, the screen in front is another one: it stays.
      if (navigation.isFocused()) router.back();
      reloadWorktrees(projectId);
    } finally {
      setRemoving(projectId, null);
    }
  };

  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content}>
      <Stack.Screen options={{ title: 'Remove worktrees' }} />
      <Text style={formStyles.title}>Remove {plural(rows.length, 'worktree')}?</Text>
      {sessions ? (
        <Text style={formStyles.warn}>
          {plural(sessions, 'running session')} here will lose {sessions === 1 ? 'its' : 'their'} folder.
        </Text>
      ) : null}
      {rows.map(({ repo, wt }) => (
        <Hint key={wt.path}>
          • {worktreeLabel(wt)} · {repo.name} · {shortPath(wt.path, homeDir)}
          {pickedNotes(wt, running.get(wt.path)?.length ?? 0) ? `\n  ${pickedNotes(wt, running.get(wt.path)?.length ?? 0)}` : ''}
        </Hint>
      ))}
      {rows.some(({ wt }) => wt.locked) ? <SwitchRow label="Unlock the locked ones" help="Left off, they stay." value={ticks.unlock} onChange={tick('unlock')} disabled={!!progress} /> : null}
      {rows.some(({ wt }) => wt.dirty) ? <SwitchRow label="Discard uncommitted changes" help="They are lost and cannot be brought back. Left off, those worktrees stay." value={ticks.force} onChange={tick('force')} disabled={!!progress} /> : null}
      {rows.some(({ wt }) => wt.branch) ? <SwitchRow label="Also delete their branches" help="One that is not merged stays and is listed." value={ticks.deleteBranch} onChange={tick('deleteBranch')} disabled={!!progress} /> : null}
      {preRemove ? (
        <Hint>
          Runs <Code>{preRemove}</Code> in each first. Where it fails, the worktree stays.
        </Hint>
      ) : null}
      <Hint>Files ignored there, like node_modules or a copied .env, go with the folders.</Hint>
      <PrimaryButton label={`Remove ${plural(count, 'worktree')}`} busyLabel={progress || 'Removing…'} busy={!!progress} disabled={!count || !online} danger onPress={submit} />
    </ScrollView>
  );
}
