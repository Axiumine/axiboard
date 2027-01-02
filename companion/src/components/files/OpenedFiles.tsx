// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';

import { AddFile } from '@/components/files/AddFile';
import { FileIcon } from '@/components/files/FileIcon';
import { FileSectionTitle } from '@/components/files/FileSectionTitle';
import { FileSelectionBar } from '@/components/files/FileSelectionBar';
import { usePullRefresh } from '@/components/PullRefresh';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { useContentMatches } from '@/files/content-search';
import { useFileMenu, useGroupMenu } from '@/files/file-menu';
import { useFileDrafts } from '@/files/drafts/useFileDrafts';
import { untitledLeft } from '@/files/untitled';
import { computerSections, localSections, unsavedSections, type FileGroup, type FileRow } from '@/files/file-rows';
import { localFileHref } from '@/files/incoming';
import { listedAgain } from '@/files/listed-again';
import { loadLocalOpened, removeLocalOpened, saveLocalOpened } from '@/files/local-opened';
import { listedFileHref } from '@/files/open-listed';
import { useShown } from '@/layout/shown';
import { useProjectTree } from '@/projects/queries';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { request, useConnection } from '@/store/connection';
import { SIDE_BACKGROUND, SIDE_EDGE } from '@/computer/look';
import { colors, spacing } from '@/theme';
import { DEVICE } from '@/shell/words';
import { FILES_FILTER_KEY, FILES_FILTERS, validFilesFilter, type FilesFilter } from '@axiboard/shared/files-sections';

/** The computer's files are found by their text too. */
const IN_FILES = ['memory', 'opened'] as const;

/**
 * The files, as the desktop sidebar's: the files other apps opened on this
 * phone (with or without a computer), then the computer's: the files pinned
 * there, the ones opened there (by dropping them on the sidebar, or with "Open
 * with"), and the agent files (CLAUDE.md, AGENTS.md, memory), Global and by project.
 * The files with text that is not saved come before them all, as there.
 * The sections follow the desktop's rules (shared/src/files-sections). Several
 * files are ticked from the menu of one, for what is done to all of them.
 */
export function OpenedFiles({ query = '' }: { query?: string }) {
  const online = useConnection((s) => s.status.state === 'online');
  const desktop = useConnection((s) => s.desktop);
  const opened = useQuery({ queryKey: ['opened-files'], queryFn: () => request('get-opened-files'), enabled: online });
  const memories = useQuery({ queryKey: ['memories'], queryFn: () => request('get-memories'), enabled: online });
  const tree = useProjectTree();
  const [filter, setFilter] = useState<FilesFilter>(() => validFilesFilter(loadPrefs()[FILES_FILTER_KEY]));
  // The row, or the project's group, whose menu is open: by its key, as a move changes where it is.
  const [menuKey, setMenuKey] = useState<string | null>(null);
  // The paths ticked; null while nothing is being selected.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  // The phone's own history lives outside React: read again when the tab comes into sight or the list changes here.
  const [localVersion, setLocalVersion] = useState(0);
  const fileMenu = useFileMenu();
  const groupMenu = useGroupMenu();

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
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time the page comes into sight
  const untitled = useMemo(() => untitledLeft(), [shown]);
  const ofComputer = useMemo(() => computerSections({ memories: memories.data, opened: opened.data, filter, projects: (tree.data?.projects || []).map((p) => ({ id: p.id, name: p.name, root: p.root, folders: p.folders })) }), [opened.data, memories.data, filter, tree.data]);
  const drafts = useFileDrafts();
  const matches = useContentMatches(IN_FILES, query);
  const sections = useMemo(() => {
    const files = [...localSections(`On this ${DEVICE}`, local), ...ofComputer];
    const wanted = query.trim().toLowerCase();
    if (!wanted) return [...unsavedSections(untitled, drafts), ...files];
    const all = files;
    return all.map((section) => ({ ...section, data: section.data.filter(({ file }) => matches?.has(file.filePath) || `${file.filename ?? ''} ${file.filePath}`.toLowerCase().includes(wanted)) })).filter((section) => section.data.length);
  }, [local, ofComputer, untitled, drafts, query, matches]);

  const chooseFilter = (value: FilesFilter) => {
    setFilter(value);
    savePrefs({ [FILES_FILTER_KEY]: value });
  };

  const toggle = ({ file, local: own, unsaved }: FileRow) => {
    if (own || unsaved) return;
    const next = new Set(picked);
    if (!next.delete(file.filePath)) next.add(file.filePath);
    setPicked(next.size ? next : null);
  };
  // A file can be in two sections: it is one file of the selection.
  const chosen = picked ? [...new Map(ofComputer.flatMap(({ data }) => data.filter(({ file }) => picked.has(file.filePath)).map((row) => [row.file.filePath, row] as const))).values()] : [];

  const open = async (row: FileRow) => {
    if (row.local) {
      router.push(localFileHref(row.local.uri) as Href);
      return;
    }
    if (row.unsaved?.href) {
      router.push(row.unsaved.href);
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

  const forgetLocal = (uri: string) => {
    const next = removeLocalOpened(loadLocalOpened(), uri);
    saveLocalOpened(next);
    setLocalVersion((v) => v + 1);
  };

  const rowMenu = ({ file, pinned, opened: isOpened, pins, local: own }: FileRow): SheetOption[] =>
    own ? [{ label: 'Remove from list', destructive: true, onPress: () => forgetLocal(own.uri) }] : [{ label: 'Select', hint: 'to pin or remove several files together', onPress: () => setPicked(new Set([file.filePath])) }, ...fileMenu({ path: file.filePath, pinned, opened: isOpened, pins })];
  const groupKey = ({ key }: FileGroup) => `group-menu:${key}`;
  const menuRow = sections.flatMap(({ data }) => data).find(({ key }) => key === menuKey);
  const menuGroup = sections.find(({ group }) => group && groupKey(group) === menuKey)?.group;

  // What the computer's part says when it shows nothing: under the phone's own files, or alone.
  let note: string | null = null;
  if (!desktop) note = 'Pair a computer to see its files.';
  else if (!online) note = 'The computer is not connected.';
  else if (!opened.isLoading && !memories.isLoading && !ofComputer.length) note = 'No files yet. Files opened on the computer or with "Open with" show here.';
  const empty = sections.length ? null : query.trim() ? 'No files match.' : note;
  const footer = sections.length && note && !ofComputer.length ? note : null;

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
        ListHeaderComponent={AddFile}
        ListEmptyComponent={empty ? <Text style={styles.empty}>{empty}</Text> : undefined}
        ListFooterComponent={footer ? <Text style={styles.empty}>{footer}</Text> : undefined}
        renderSectionHeader={({ section }) => <FileSectionTitle title={section.title} group={section.group} onMenu={groupMenu && !picked ? (group) => setMenuKey(groupKey(group)) : undefined} />}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => (picked ? toggle(item) : open(item))}
            onLongPress={() => (picked ? toggle(item) : item.unsaved ? undefined : setMenuKey(item.key))}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            accessibilityRole={picked ? 'checkbox' : 'button'}
            accessibilityState={picked ? { checked: picked.has(item.file.filePath), disabled: !!item.local || !!item.unsaved } : undefined}
            accessibilityLabel={`${item.file.filename || item.file.filePath}${item.pinned ? ', pinned' : ''}`}
          >
            {picked && !item.local && !item.unsaved ? <Ionicons name={picked.has(item.file.filePath) ? 'checkbox' : 'square-outline'} size={20} color={picked.has(item.file.filePath) ? colors.accent : colors.textDim} /> : null}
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
      {picked ? <FileSelectionBar rows={chosen} onDone={() => setPicked(null)} /> : null}
      <Sheet visible={!!menuRow || !!menuGroup} title={menuRow?.file.filePath ?? menuGroup?.label} options={menuRow ? rowMenu(menuRow) : menuGroup && groupMenu ? groupMenu(menuGroup) : []} onClose={() => setMenuKey(null)} />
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.lg },
  pressed: { backgroundColor: colors.raised },
  rowText: { flex: 1, minWidth: 0 },
  name: { color: colors.text, fontSize: 15 },
  gone: { color: colors.textFaint, textDecorationLine: 'line-through' },
  away: { color: colors.textFaint },
  meta: { color: colors.textFaint, fontSize: 12 },
  empty: { color: colors.textFaint, textAlign: 'center', marginTop: spacing.xl, paddingHorizontal: spacing.lg },
});
