// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactElement } from 'react';
import { Alert, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { ModalKeyboard } from '@/components/ModalKeyboard';
import { Chips, Field, Hint, Label, PrimaryButton, SelectRow } from '@/components/form';
import { bodyOf, enqueueRequest, folderChoices, levelChoices, loadedOf, runKeys, sourcesOfMarks, startPicked, trustRequest, type WorkLists } from '@/factory/queue-model';
import { useFactorySend } from '@/factory/queries';
import { useWorkItems } from '@/factory/work-queries';
import { useWindowInsets } from '@/layout/bottomInset';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import { FILTER_PLACEHOLDER, FOLDER_LABEL, LEVEL_FIELD, SOURCES, TAB_LABELS, issueFolderHint, moveKey, queueTitle, runLabel, titleOf, toggled, trustQuestion } from '@axiboard/shared/factory-queue-lists';
import type { FactoryLevel, FactorySource } from '@axiboard/shared/factory-types';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { FactoryButton } from './FactoryButton';
import { FactoryQueueNote, FactoryQueueRow } from './FactoryQueueRows';

export type QueueMode = 'queue' | 'one';

/** The order the picked items run in, and the buttons that move one up or down. */
function Order({ keys, lists, onMove }: { keys: readonly string[]; lists: WorkLists; onMove: (key: string, delta: -1 | 1) => void }) {
  return (
    <View style={styles.order} accessibilityLabel="Run order">
      <Label>Run order</Label>
      {keys.map((key, index) => {
        const title = titleOf(lists, key);
        return (
          <View key={key} style={styles.orderRow}>
            <Text style={styles.orderTitle} numberOfLines={1}>
              {title}
            </Text>
            <FactoryButton label="↑" disabled={index === 0} onPress={() => onMove(key, -1)} />
            <FactoryButton label="↓" disabled={index === keys.length - 1} onPress={() => onMove(key, 1)} />
          </View>
        );
      })}
    </View>
  );
}

/** The picker itself; it is made again, with nothing carried over, each time the sheet opens. */
function QueueBody({ project, state, mode, onClose }: { project: Project; state: FactoryStateDto; mode: QueueMode; onClose: () => void }) {
  const one = mode === 'one';
  const [tab, setTab] = useState<FactorySource>('plan');
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => startPicked(state));
  const [folder, setFolder] = useState('');
  const [level, setLevel] = useState<FactoryLevel>(state.level);
  const [order, setOrder] = useState<readonly string[]>([]);
  const { busy, send } = useFactorySend(project.id);
  const queryClient = useQueryClient();
  // The marks start picked: the lists they are in are read at once, so only the ones that still have an item count.
  const marked = sourcesOfMarks(state.marks ?? []);
  const queries = { plan: useWorkItems(project.id, 'plan', tab === 'plan' || marked.includes('plan')), todo: useWorkItems(project.id, 'todo', tab === 'todo' || marked.includes('todo')), issue: useWorkItems(project.id, 'issue', tab === 'issue' || marked.includes('issue')) };
  const lists: WorkLists = Object.fromEntries(SOURCES.map((source) => [source, loadedOf(queries[source])]));
  const keys = runKeys(lists, picked, order, state.jobs, one);
  const levels = levelChoices(state.level);
  const hint = issueFolderHint(folder, keys);
  const body = bodyOf(tab, lists[tab], filter, new Set(keys), state.jobs);

  const trust = (login: string) =>
    Alert.alert('Trust this bot', trustQuestion(login), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Trust',
        onPress: () => {
          void send(trustRequest(login));
        },
      },
    ]);
  const run = async () => {
    if (keys.length === 0 || busy) return;
    if (await send(enqueueRequest(keys, level, folder))) onClose();
  };

  const retry = () => {
    void queryClient.invalidateQueries({ queryKey: ['factory', project.id, 'work', tab] });
  };
  // The rows are a list that draws what is on the screen (a plan or the todos can hold hundreds), with the choices after them, and
  // the button that runs is fixed under it, so it is never at the end of a long list.
  const top = (
    <>
      <Chips items={SOURCES.map((source) => ({ key: source, label: TAB_LABELS[source] }))} selected={tab} onSelect={setTab} />
      <Field value={filter} onChangeText={setFilter} placeholder={FILTER_PLACEHOLDER} accessibilityLabel="Filter" />
      {body.kind === 'note' ? <FactoryQueueNote text={body.text} error={body.error} retry={body.retry} onRetry={retry} /> : null}
    </>
  );
  const choices = (
    <>
      {!one && keys.length > 1 ? <Order keys={keys} lists={lists} onMove={(key, delta) => setOrder(moveKey(keys, key, delta))} /> : null}
      {(state.folders ?? []).length > 0 ? (
        <>
          <Label>{FOLDER_LABEL}</Label>
          <SelectRow title={FOLDER_LABEL} choices={folderChoices(state.folders)} selected={folder} onSelect={setFolder} />
          {hint === null ? null : <Hint>{hint}</Hint>}
        </>
      ) : null}
      <Label>{LEVEL_FIELD}</Label>
      <SelectRow title={LEVEL_FIELD} choices={levels} selected={level} onSelect={(key) => setLevel(key as FactoryLevel)} />
    </>
  );

  return (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>{queueTitle(one)}</Text>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
      </View>
      <FlatList
        data={body.kind === 'rows' ? body.rows : []}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => <FactoryQueueRow row={item} radio={one} onPick={(key) => setPicked(toggled(picked, key, one))} onTrust={trust} />}
        ListHeaderComponent={top}
        ListFooterComponent={choices}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        extraData={picked}
      />
      <View style={styles.footer}>
        <PrimaryButton
          label={runLabel(one, keys.length)}
          busy={busy}
          disabled={keys.length === 0}
          onPress={() => {
            void run();
          }}
        />
      </View>
    </>
  );
}

/** "Run the queue" and "Run one item…": a sheet over the whole screen, where the user picks what the factory builds and how far it goes for this run. */
export function FactoryQueueSheet({ project, state, mode, visible, onClose }: { project: Project; state: FactoryStateDto; mode: QueueMode; visible: boolean; onClose: () => void }) {
  const insets = useWindowInsets();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <ModalKeyboard style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>{visible ? <QueueBody project={project} state={state} mode={mode} onClose={onClose} /> : null}</ModalKeyboard>
    </Modal>
  );
}

/**
 * The picker and the way to open it: the tab draws `element` once and gives `open` to the run section's `onPick`. Each opening starts
 * with what is marked picked and nothing else carried over.
 */
export function useQueueSheet(project: Project, state: FactoryStateDto): { open: (mode: QueueMode) => void; element: ReactElement } {
  const [mode, setMode] = useState<QueueMode | null>(null);
  const [last, setLast] = useState<QueueMode>('queue');
  const element = <FactoryQueueSheet project={project} state={state} mode={mode ?? last} visible={mode !== null} onClose={() => setMode(null)} />;
  return {
    open: (next) => {
      setLast(next);
      setMode(next);
    },
    element,
  };
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  cancel: { color: colors.accent, fontSize: 15 },
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.lg },
  footer: { padding: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  order: { gap: spacing.xs, marginTop: spacing.sm },
  orderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  orderTitle: { flex: 1, color: colors.text, fontSize: 15 },
});
