// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';

import { FileIcon } from '@/components/files/FileIcon';
import { usePullRefresh } from '@/components/PullRefresh';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { localFileHref } from '@/files/incoming';
import { listedAgain } from '@/files/listed-again';
import { loadLocalOpened, removeLocalOpened, saveLocalOpened, type LocalOpened } from '@/files/local-opened';
import { listedFileHref } from '@/files/open-listed';
import { useShown } from '@/layout/shown';
import { act, useProjectTree } from '@/projects/queries';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { request, useConnection } from '@/store/connection';
import { SIDE_BACKGROUND, SIDE_EDGE } from '@/computer/look';
import { colors, spacing } from '@/theme';
import { DEVICE } from '@/shell/words';
import { buildFilesSections, FILES_FILTER_KEY, FILES_FILTERS, validFilesFilter, type FileEntry, type FilesFilter } from '@axiboard/shared/files-sections';
import type { OpenedFilesAnswer } from '@axiboard/shared/remote/dto-files';

type Row = { key: string; file: FileEntry; pinned: boolean; opened: boolean; local?: LocalOpened };
type Section = { key: string; title: string; data: Row[] };

/**
 * The files, as the desktop sidebar's: the files other apps opened on this
 * phone (with or without a computer), then the computer's: the files pinned
 * there, the ones opened there (by dropping them on the sidebar, or with "Open
 * with"), and the agent files (CLAUDE.md, AGENTS.md, memory), Global and by project.
 * The sections follow the desktop's rules (shared/src/files-sections).
 */
export function OpenedFiles({ query = '' }: { query?: string }) {
  const online = useConnection((s) => s.status.state === 'online');
  const desktop = useConnection((s) => s.desktop);
  const opened = useQuery({ queryKey: ['opened-files'], queryFn: () => request('get-opened-files'), enabled: online });
  const memories = useQuery({ queryKey: ['memories'], queryFn: () => request('get-memories'), enabled: online });
  const tree = useProjectTree();
  const [filter, setFilter] = useState<FilesFilter>(() => validFilesFilter(loadPrefs()[FILES_FILTER_KEY]));
  const [menu, setMenu] = useState<Row | null>(null);
  // The phone's own history lives outside React: read again when the tab comes into sight or the list changes here.
  const [localVersion, setLocalVersion] = useState(0);
  const queryClient = useQueryClient();

  // The computer's lists change as files are opened there: read them again each time the tab comes into sight.
  const shown = useShown();
  const { refetch: refetchOpened } = opened;
  const { refetch: refetchMemories } = memories;
  useEffect(() => {
    if (!shown || !online) return;
    refetchOpened();
    refetchMemories();
  }, [shown, online, refetchOpened, refetchMemories]);
  const pull = usePullRefresh(() => Promise.all([opened.refetch(), memories.refetch()]));

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const local = useMemo(() => loadLocalOpened(), [shown, localVersion]);
  const localSection = useMemo<Section[]>(
    () =>
      local.length
        ? [
            {
              key: 'local',
              title: `On this ${DEVICE}`,
              data: local.map((entry) => ({
                key: `local:${entry.uri}`,
                file: { filePath: entry.uri, filename: entry.name, displayPath: new Date(entry.openedAt).toLocaleString() },
                pinned: false,
                opened: false,
                local: entry,
              })),
            },
          ]
        : [],
    [local],
  );

  const computerSections = useMemo<Section[]>(() => {
    if (!opened.data && !memories.data) return [];
    const built = buildFilesSections({
      agents: memories.data,
      opened: opened.data,
      filter,
      projects: (tree.data?.projects || []).map((p) => ({ id: p.id, name: p.name, root: p.root, folders: p.folders })),
    });
    const pinnedPaths = new Set((opened.data?.pinned || []).map((f) => f.filePath));
    const openedPaths = new Set((opened.data?.opened || []).map((f) => f.filePath));
    const rows = (key: string, files: FileEntry[]): Row[] =>
      files.map((file) => ({
        key: `${key}:${file.filePath}`,
        file,
        pinned: pinnedPaths.has(file.filePath),
        opened: openedPaths.has(file.filePath),
      }));
    return [
      { key: 'pinned', title: 'Pinned', data: rows('pinned', built.pinned) },
      ...built.pinnedGroups.map((g) => ({ key: `pinned-group:${g.key}`, title: g.label, data: rows(g.key, g.files) })),
      { key: 'opened', title: 'Opened', data: rows('opened', built.opened) },
      ...built.groups.map((g) => ({ key: `group:${g.key}`, title: g.label, data: rows(g.key, g.files) })),
    ].filter((section) => section.data.length);
  }, [opened.data, memories.data, filter, tree.data]);
  const sections = useMemo(() => {
    const all = [...localSection, ...computerSections];
    const wanted = query.trim().toLowerCase();
    if (!wanted) return all;
    return all.map((section) => ({ ...section, data: section.data.filter(({ file }) => `${file.filename ?? ''} ${file.filePath}`.toLowerCase().includes(wanted)) })).filter((section) => section.data.length);
  }, [localSection, computerSections, query]);

  const chooseFilter = (value: FilesFilter) => {
    setFilter(value);
    savePrefs({ [FILES_FILTER_KEY]: value });
  };

  const open = async (row: Row) => {
    if (row.local) {
      router.push(localFileHref(row.local.uri) as Href);
      return;
    }
    // One the computer could not reach is looked up again there.
    const file = row.file.unreachable ? await listedAgain(row.file, refetchOpened) : row.file;
    if (file.unreachable) {
      Alert.alert('Cannot be reached', `${file.filePath} cannot be reached on the computer now. Try again in a moment.`);
      return;
    }
    if (file.exists === false) {
      Alert.alert('File not found', `${file.filePath} is no longer on the computer.`);
      return;
    }
    router.push(await listedFileHref(file.filePath));
  };

  // Pinning or dropping a file answers with the lists as they are now.
  const change = async (method: 'set-file-pinned' | 'remove-opened-file', params: unknown[]) => {
    try {
      const lists = await act<OpenedFilesAnswer>(method, params);
      queryClient.setQueryData(['opened-files'], lists);
    } catch (err: any) {
      Alert.alert('That did not work', err?.message || String(err));
    }
  };

  const forgetLocal = (uri: string) => {
    const next = removeLocalOpened(loadLocalOpened(), uri);
    saveLocalOpened(next);
    setLocalVersion((v) => v + 1);
  };

  const menuOptions = (row: Row): SheetOption[] =>
    row.local
      ? [{ label: 'Remove from list', destructive: true, onPress: () => forgetLocal(row.local!.uri) }]
      : [{ label: row.pinned ? 'Unpin' : 'Pin', onPress: () => change('set-file-pinned', [row.file.filePath, !row.pinned]) }, ...(row.opened ? [{ label: 'Remove from list', destructive: true, onPress: () => change('remove-opened-file', [row.file.filePath]) }] : [])];

  // What the computer's part says when it shows nothing: under the phone's own files, or alone.
  let note: string | null = null;
  if (!desktop) note = 'Pair a computer to see its files.';
  else if (!online) note = 'The computer is not connected.';
  else if (!opened.isLoading && !memories.isLoading && !computerSections.length) note = 'No files yet. Files opened on the computer or with "Open with" show here.';
  const empty = sections.length ? null : query.trim() ? 'No files match.' : note;
  const footer = sections.length && note && !computerSections.length ? note : null;

  return (
    <View style={styles.screen}>
      <ScrollView horizontal style={styles.filters} contentContainerStyle={styles.filtersContent} showsHorizontalScrollIndicator={false}>
        {FILES_FILTERS.map(([value, label]) => (
          <Pressable key={value} onPress={() => chooseFilter(value)} style={[styles.filter, filter === value && styles.filterOn]} accessibilityRole="button" accessibilityState={{ selected: filter === value }}>
            <Text style={[styles.filterText, filter === value && styles.filterTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {online && (opened.isLoading || memories.isLoading) ? <ActivityIndicator style={{ margin: spacing.xl }} color={colors.accent} /> : null}
      <SectionList
        sections={sections}
        keyExtractor={(row) => row.key}
        refreshControl={pull}
        stickySectionHeadersEnabled={false}
        ListEmptyComponent={empty ? <Text style={styles.empty}>{empty}</Text> : undefined}
        ListFooterComponent={footer ? <Text style={styles.empty}>{footer}</Text> : undefined}
        renderSectionHeader={({ section }) => <Text style={styles.sectionTitle}>{section.title}</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => open(item)} onLongPress={() => setMenu(item)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${item.file.filename || item.file.filePath}${item.pinned ? ', pinned' : ''}`}>
            <FileIcon name={String(item.file.filename || '')} />
            <View style={styles.rowText}>
              <Text style={[styles.name, item.file.unreachable ? styles.away : item.file.exists === false && styles.gone]} numberOfLines={1}>
                {item.file.filename || item.file.filePath}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {[item.file.unreachable && 'Cannot be reached now', item.file.projectName, item.file.displayPath].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </Pressable>
        )}
      />
      <Sheet visible={!!menu} title={menu?.file.filePath} options={menu ? menuOptions(menu) : []} onClose={() => setMenu(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: SIDE_BACKGROUND },
  filters: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  filtersContent: { gap: spacing.sm, paddingHorizontal: SIDE_EDGE, paddingVertical: spacing.sm },
  filter: { height: 32, paddingHorizontal: spacing.md, borderRadius: 16, borderWidth: 1, borderColor: colors.border, justifyContent: 'center', backgroundColor: colors.surface },
  filterOn: { borderColor: colors.accent },
  filterText: { color: colors.textDim, fontSize: 13 },
  filterTextOn: { color: colors.text },
  sectionTitle: { color: colors.textFaint, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.lg },
  pressed: { backgroundColor: colors.raised },
  rowText: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 15 },
  gone: { color: colors.textFaint, textDecorationLine: 'line-through' },
  away: { color: colors.textFaint },
  meta: { color: colors.textFaint, fontSize: 12 },
  empty: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
});
