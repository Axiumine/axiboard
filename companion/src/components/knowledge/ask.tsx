// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { KButton, kstyles } from '@/components/knowledge/parts';
import { Sheet } from '@/components/Sheet';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { baseName } from '@/files/computer-path';
import { knowledgeAction, QUERY_TIMEOUT_MS } from '@/knowledge/queries';
import { launchTarget } from '@/projects/model';
import { useOpenSession } from '@/projects/open-session';
import { act, useProject } from '@/projects/queries';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { INDEX_MODES } from '@axiboard/shared/knowledge-model';

// What the desktop's Node Knowledge tab does besides asking the graph: "Ask an
// agent…", "Index every folder" and a folder's ignore rules.

export type AskDefaults = { change?: string; base_branch?: string };

/** A session that starts on one of codebase-memory-mcp's prompts, written for the folder's graph. */
export function AskAgent({ projectId, folder, kind, defaults = {} }: { projectId: string; folder: string; kind: 'explore' | 'review'; defaults?: AskDefaults }) {
  const review = kind === 'review';
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [change, setChange] = useState('');
  const [base, setBase] = useState('');
  const { project } = useProject(projectId);
  const supported = useCapability('knowledge-prompt');
  const online = useConnection((s) => s.status.state === 'online');
  const refreshLive = useConnection((s) => s.refreshLive);
  const openSession = useOpenSession();
  const harnesses = useQuery({ queryKey: ['harnesses'], queryFn: () => request('get-harnesses'), enabled: online && open });
  const clis = (harnesses.data || []).filter((h) => h.enabled);

  const show = () => {
    setChange(defaults.change || 'the uncommitted changes');
    setBase(defaults.base_branch || '');
    setOpen(true);
  };
  const start = async (runtime: string) => {
    if (!project) return;
    if (!review && !question.trim()) {
      Alert.alert('Not started', 'Write the question first');
      return;
    }
    const args = review ? { change: change.trim(), base_branch: base.trim() } : { question: question.trim() };
    try {
      const prompt = await act<{ text: string }>('knowledge-prompt', [projectId, folder, review ? 'review_change_impact' : 'explore_codebase', args], { timeoutMs: QUERY_TIMEOUT_MS });
      const result = await request<{ sessionId?: string; error?: string }>('launch-session', [{ mode: 'new', ...launchTarget(project, null), runtime, initialPrompt: prompt.text }]);
      if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
      await refreshLive();
      openSession(result.sessionId, 'terminal');
    } catch (err: any) {
      Alert.alert('Could not start the session', err.message);
    }
  };

  if (!supported || !project) return null;
  const input = (value: string, set: (v: string) => void, label: string, placeholder: string, multiline = false) => (
    <View style={styles.field}>
      <Text style={kstyles.help}>{label}</Text>
      <VoiceInput style={[kstyles.input, multiline && styles.multiline]} value={value} onChangeText={set} placeholder={placeholder} placeholderTextColor={colors.textFaint} multiline={multiline} accessibilityLabel={label} />
    </View>
  );
  return (
    <>
      <KButton label="Ask an agent…" onPress={show} />
      <Sheet
        visible={open}
        title={review ? 'Review the change with an agent' : 'Ask an agent about the code'}
        onClose={() => setOpen(false)}
        options={(clis.length ? clis : [{ id: 'claude', label: 'Claude' }]).map((cli) => ({
          label: `Start session with ${cli.label}`,
          onPress: () => {
            void start(cli.id);
          },
        }))}
      >
        {review ? (
          <>
            {input(change, setChange, 'The change', 'the uncommitted changes')}
            {input(base, setBase, 'Base branch (empty: main or master)', '')}
          </>
        ) : (
          input(question, setQuestion, `Question about ${baseName(folder)}`, 'How does a request reach the database?', true)
        )}
        <Text style={[kstyles.help, styles.field]}>
          The session starts in this project with codebase-memory-mcp&apos;s {review ? 'change-impact review' : 'graph-first exploration'} prompt for {baseName(folder)}.
        </Text>
      </Sheet>
    </>
  );
}

/** Index every folder of the project at once. */
export function IndexAll({ projectId, mode }: { projectId: string; mode: (typeof INDEX_MODES)[number]['id'] }) {
  const [busy, setBusy] = useState(false);
  const supported = useCapability('knowledge-index-all');
  const run = async () => {
    setBusy(true);
    try {
      await knowledgeAction('knowledge-index-all', [projectId, { mode }]);
    } catch (err: any) {
      Alert.alert('Indexing did not start', err.message);
    }
    setBusy(false);
  };
  return supported ? <KButton label="Index every folder" busy={busy} onPress={run} /> : null;
}

/** The folder's .cbmignore in the editor, made empty first when the folder has none. */
export function IgnoreRules({ folder }: { folder: string }) {
  const [busy, setBusy] = useState(false);
  const canCreate = useCapability('create-project-entry');
  const open = async () => {
    setBusy(true);
    try {
      const there = await act('read-project-file', [folder, '.cbmignore']).then(
        () => true,
        () => false,
      );
      if (!there) await act('create-project-entry', [folder, '', '.cbmignore', 'file']);
      router.push({ pathname: '/file', params: { root: folder, path: '.cbmignore' } });
    } catch (err: any) {
      Alert.alert('Could not open the ignore rules', err.message);
    }
    setBusy(false);
  };
  return canCreate ? <KButton label="Ignore rules" busy={busy} onPress={open} /> : null;
}

const styles = StyleSheet.create({
  field: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, gap: 4 },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
});
