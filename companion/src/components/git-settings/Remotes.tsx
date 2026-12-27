// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Field, formStyles, Hint, PrimaryButton, SwitchRow } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { attempt, call, type Remote } from '@/git/graph-settings';
import { colors, spacing } from '@/theme';

/** `remote` null adds one. */
type Editing = { remote: Remote | null };

/** A repository's remotes: shown or not in the graph, fetched (with prune), added, edited and deleted. */
export function Remotes({ projectId, folder, remotes, hidden, onVisible, prune, pruneTags }: { projectId: string; folder: string; remotes: readonly Remote[]; hidden: Record<string, boolean>; onVisible: (name: string, visible: boolean) => void; prune: boolean; pruneTags: boolean }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState('');
  const run = async (title: string, actionId: string, params: Record<string, unknown>) => {
    setBusy(title);
    const done = await attempt(title, () => call('run-git-graph-action', [projectId, folder, actionId, params], 130_000));
    setBusy('');
    await client.invalidateQueries({ queryKey: ['git-remotes', projectId, folder] });
    await client.invalidateQueries({ queryKey: ['git-graph', projectId, folder] });
    return done;
  };
  const remove = ({ name }: Remote) =>
    Alert.alert('Delete remote', `Delete the remote ${name}? Its remote branches leave the repository.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void run(`Deleting ${name}`, 'deleteRemote', { name });
        },
      },
    ]);
  return (
    <>
      {remotes.map((remote) => (
        <View key={remote.name} style={styles.remote}>
          <SwitchRow label={remote.name} help={remote.url} value={hidden[remote.name] !== false} onChange={(visible) => onVisible(remote.name, visible)} />
          <View style={styles.actions}>
            <Pressable
              onPress={() => {
                void run(`Fetching ${remote.name}`, 'fetchRemote', { remote: remote.name, prune, pruneTags });
              }}
              disabled={!!busy}
              accessibilityRole="button"
            >
              <Text style={formStyles.link}>Fetch</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                void run(`Pruning ${remote.name}`, 'fetchRemote', { remote: remote.name, prune: true, pruneTags });
              }}
              disabled={!!busy}
              accessibilityRole="button"
            >
              <Text style={formStyles.link}>Fetch and prune</Text>
            </Pressable>
            <Pressable onPress={() => setEditing({ remote })} accessibilityRole="button" accessibilityLabel={`Edit ${remote.name}`}>
              <Ionicons name="create-outline" size={18} color={colors.accent} />
            </Pressable>
            <Pressable onPress={() => remove(remote)} accessibilityRole="button" accessibilityLabel={`Delete ${remote.name}`}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </Pressable>
          </View>
        </View>
      ))}
      {!remotes.length ? <Hint>No remotes configured.</Hint> : null}
      {busy ? <Hint>{busy}…</Hint> : null}
      <Pressable onPress={() => setEditing({ remote: null })} accessibilityRole="button">
        <Text style={formStyles.link}>Add Remote…</Text>
      </Pressable>
      {editing ? <RemoteSheet editing={editing} onClose={() => setEditing(null)} onSave={(actionId, params) => run('Remote', actionId, params)} /> : null}
    </>
  );
}

function RemoteSheet({ editing: { remote }, onClose, onSave }: { editing: Editing; onClose: () => void; onSave: (actionId: string, params: Record<string, unknown>) => Promise<boolean> }) {
  const [name, setName] = useState(remote?.name ?? '');
  const [url, setUrl] = useState(remote?.url ?? '');
  const save = () => {
    const params = remote ? { oldName: remote.name, newName: name.trim(), url: url.trim() } : { name: name.trim(), url: url.trim() };
    void onSave(remote ? 'editRemote' : 'addRemote', params).then((done) => {
      if (done) onClose();
    });
  };
  return (
    <Sheet visible title={remote ? `Edit ${remote.name}` : 'Add remote'} onClose={onClose}>
      <View style={styles.sheet}>
        <Field value={name} onChangeText={setName} placeholder="Name" accessibilityLabel="Name" />
        <Field value={url} onChangeText={setUrl} placeholder="URL" accessibilityLabel="URL" />
        <PrimaryButton label="Save" disabled={!name.trim() || !url.trim()} onPress={save} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  remote: { gap: spacing.xs },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  sheet: { padding: spacing.lg, gap: spacing.sm },
});
