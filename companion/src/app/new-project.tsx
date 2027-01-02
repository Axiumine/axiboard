// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { folderSpecs } from '@axiboard/shared/create-preview';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { Section, SectionLink } from '@/components/project/Section';
import { CreatePreview } from '@/components/projects/CreatePreview';
import { NewProjectFolder } from '@/components/projects/NewProjectFolder';
import { Sheet } from '@/components/Sheet';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { pickIcon, uploadIcon, type PickedIcon } from '@/projects/icon';
import { useNewFolders } from '@/projects/new-project';
import { usePickedFolders } from '@/projects/picked';
import { act } from '@/projects/queries';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

interface Template {
  kind: string;
  name: string;
  description?: string;
}

/**
 * New project, with what the desktop's dialog has: a name, the folders it works
 * in (in place or as new worktrees, with the repositories found inside the
 * first), the branch of the worktrees; and a template and an icon.
 */
export default function NewProjectScreen() {
  const insets = useSafeAreaInsets();
  const online = useConnection((s) => s.status.state === 'online');
  const queryClient = useQueryClient();
  const canTemplate = useCapability('list-templates');
  const canIcon = useCapability('import-project-icon');
  const [name, setName] = useState('');
  const [branch, setBranch] = useState('');
  const [shared, setShared] = useState(true);
  const [template, setTemplate] = useState<Template | null>(null);
  const [picking, setPicking] = useState(false);
  const [icon, setIcon] = useState<PickedIcon | null>(null);
  const [busy, setBusy] = useState(false);
  const { folders, scanning, add, change, remove } = useNewFolders();
  const templates = useQuery({
    queryKey: ['templates'],
    queryFn: () => request<{ templates?: Template[] }>('list-templates'),
    enabled: online && canTemplate,
  });

  const picked = usePickedFolders((s) => s.paths);
  useEffect(() => {
    if (!picked.length) return;
    usePickedFolders.getState().pick([]);
    add(picked);
  }, [picked, add]);
  // What an earlier form left behind is not this one's.
  useEffect(() => usePickedFolders.getState().pick([]), []);

  const worktrees = folders.some((f) => f.mode === 'worktree');
  const undecided = folders.some((f) => f.mode === null && f.git?.git === true);
  const blocked = undecided ? 'Choose how to work in each repository first.' : scanning ? 'Still looking for repositories.' : '';

  const chooseIcon = () => {
    pickIcon()
      .then((made) => {
        if (made) setIcon(made);
      })
      .catch((err: Error) => Alert.alert('Could not use the picture', err.message));
  };

  const create = async () => {
    if (!name.trim()) return Alert.alert('New project', 'Give the project a name.');
    setBusy(true);
    try {
      const spec = {
        name: name.trim(),
        ...(folders.length ? { folders: folderSpecs(folders, shared), sharedBranch: shared, branchName: shared ? branch.trim() : '' } : {}),
        ...(template ? { template: template.kind } : {}),
      };
      // Worktrees take a while to make.
      const result = await act<{ project?: { id: string }; error?: string; errors?: string[]; warnings?: string[] }>('create-project', [spec], { timeoutMs: 120_000 });
      if (!result?.project) throw new Error(result?.error || 'Could not create the project.');
      const { id } = result.project;
      if (icon) await uploadIcon(id, icon).catch((err: Error) => Alert.alert('The project was made without the icon', err.message));
      queryClient.invalidateQueries({ queryKey: ['project-tree'] });
      router.replace({ pathname: '/project/[id]', params: { id } });
      if (result.errors?.length) {
        Alert.alert('Project created, but some worktrees could not be made', `${result.errors.join('\n')}\n\nAttach them again from the project settings.`);
      }
      // Worktrees that are there although a hook of theirs failed.
      if (result.warnings?.length) Alert.alert('Project created', result.warnings.join('\n'));
    } catch (err: any) {
      Alert.alert('Could not create the project', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.screen} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}>
      <Section title="Name">
        <VoiceInput value={name} onChangeText={setName} placeholder="Website redesign" placeholderTextColor={colors.textFaint} style={styles.input} autoFocus />
      </Section>
      <Section title="Works in">
        {folders.length ? null : <Text style={styles.note}>None yet. A project can work in its own folder alone.</Text>}
        {folders.map((folder) => (
          <NewProjectFolder key={folder.path} folder={folder} ownBranch={!shared} onChange={(patch) => change(folder.path, patch)} onRemove={() => remove(folder.path)} />
        ))}
        {scanning ? <Text style={styles.note}>Looking for repositories inside…</Text> : null}
        <SectionLink label="Add folder" onPress={() => router.push({ pathname: '/folders', params: { pick: '1' } })} />
      </Section>
      {worktrees ? (
        <Section title="Worktree branch">
          <View style={styles.switchRow}>
            <Text style={styles.text}>Same branch in every repo</Text>
            <Switch value={shared} onValueChange={setShared} />
          </View>
          {shared ? (
            <VoiceInput value={branch} onChangeText={setBranch} placeholder="Empty: the project name" placeholderTextColor={colors.textFaint} style={styles.input} autoCapitalize="none" autoCorrect={false} />
          ) : (
            <Text style={styles.note}>Each worktree names its own branch above; empty means the project name.</Text>
          )}
        </Section>
      ) : null}
      {templates.data?.templates?.length ? (
        <Section title="Template">
          <SectionLink label={template?.name || 'None'} onPress={() => setPicking(true)} />
        </Section>
      ) : null}
      {canIcon ? (
        <Section title="Icon">
          <SectionLink label={icon ? `${icon.name} (tap to change)` : 'Choose a picture…'} onPress={chooseIcon} />
          {icon ? <SectionLink label="No picture" onPress={() => setIcon(null)} /> : null}
        </Section>
      ) : null}
      {name.trim() ? <CreatePreview name={name} folders={folders} shared={shared} branch={branch} /> : null}
      <View style={styles.footer}>
        {blocked ? <Text style={styles.note}>{blocked}</Text> : null}
        <FactoryButton label={busy ? (worktrees ? 'Creating worktrees…' : 'Creating…') : 'Create project'} disabled={busy || !online || !!blocked} onPress={create} />
      </View>
      <Sheet visible={picking} title="Template" options={[{ kind: '', name: 'None' }, ...(templates.data?.templates || [])].map((t: Template) => ({ label: t.name, hint: t.description, onPress: () => setTemplate(t.kind ? t : null) }))} onClose={() => setPicking(false)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.sm },
  text: { color: colors.text, fontSize: 15 },
  note: { color: colors.textFaint, fontSize: 13, paddingVertical: 4 },
  footer: { padding: spacing.lg, gap: spacing.sm },
});
