// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's code graph settings and its folders: index, delete a graph, link the repositories.
import type { ReactNode } from 'react';
import { baseName } from '@axiboard/shared/overview/paths';
import { folderLabel, linkableFolders } from '@axiboard/shared/knowledge-view';
import type { KnowledgeFolder } from '@axiboard/shared/remote/dto-review';
import { useKeys, useShell } from '../../ui/hooks';
import { deleteGraph, indexAll, indexFolder, linkRepositories, saveSettings } from './actions';
import type { SettingsPatch } from './actions';
import { pickedPatch, projectSettingRows } from './project-settings';
import type { SettingRow } from './project-settings';
import type { Row, Section } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { agentSection, folderNotes } from './sections-status';
import type { TabProps } from './tab-props';
import { useRun } from './use-actions';
import { useIgnoreRules } from './use-open';

function sectionsOf({ status }: TabProps, settings: SettingRow[]): Section[] {
  const folders = status.folders.map((f): Row => ({ id: f.path, path: f.path, title: folderLabel(f), detail: folderNotes(f).join(' · ') }));
  const agents = agentSection(status);
  return [{ id: 'graph', title: 'Code graph', rows: settings }, { id: 'folders', title: 'Folders', rows: folders }, ...(agents ? [agents] : [])];
}

/** Saves a setting: a switch at once, a list after a pick. */
function useChange({ projectId, reload }: TabProps): (setting: SettingRow) => void {
  const { link, dialogs } = useShell();
  const run = useRun();
  const save = async (patch: SettingsPatch): Promise<void> => {
    await saveSettings(link, projectId, patch);
    reload();
  };
  return (setting) =>
    run(async () => {
      if (setting.patch) return save(setting.patch);
      const picked = await dialogs.pick({ title: setting.title, choices: setting.options });
      if (picked !== null) await save(pickedPatch(setting.id, picked));
    });
}

function useFolderActions({ projectId, status, reload }: TabProps) {
  const { link, dialogs } = useShell();
  const run = useRun();
  const rules = useIgnoreRules(projectId);
  const then = (job: () => Promise<unknown>): void =>
    run(async () => {
      await job();
      reload();
    });
  const remove = (folder: KnowledgeFolder): void =>
    then(async () => {
      const title = `Delete the code graph of ${baseName(folder.path)}?`;
      const text = 'codebase-memory-mcp forgets what it read there, and its decision record. The folder is not touched.';
      if (await dialogs.confirm({ title, text, yes: 'Delete graph', danger: true })) await deleteGraph(link, { projectId, folder: folder.path });
    });
  return {
    index: (folder: KnowledgeFolder) => then(() => indexFolder(link, { projectId, folder: folder.path })),
    indexAll: () => then(() => indexAll(link, projectId, status.settings.mode)),
    linkNow: () => then(() => linkRepositories(link, projectId)),
    ignore: (folder: KnowledgeFolder) => run(() => rules(folder.path)),
    remove,
  };
}

export function SettingsTab(props: TabProps): ReactNode {
  const { status, focused } = props;
  const settings = projectSettingRows(status);
  const cursor = useSectionCursor(sectionsOf(props, settings));
  const change = useChange(props);
  const actions = useFolderActions(props);
  const { navigation } = useShell();
  const folder = status.folders.find((f) => cursor.sectionId === 'folders' && f.path === cursor.row?.path);
  const deletable = folder?.indexed && folder.mode !== 'project' ? folder : null;
  useKeys(focused, [
    { key: 'i', label: folder ? 'index' : '', run: () => (folder ? actions.index(folder) : undefined) },
    { key: 'shift+i', label: 'index every folder', run: actions.indexAll },
    { key: 'd', label: deletable ? 'delete graph' : '', run: () => (deletable ? actions.remove(deletable) : undefined) },
    { key: 'o', label: folder ? 'ignore rules' : '', run: () => (folder ? actions.ignore(folder) : undefined) },
    { key: 'l', label: linkableFolders(status.folders).length > 1 ? 'link now' : '', run: actions.linkNow },
    // The desktop's Settings view has the program and its session here.
    { key: 'p', label: 'the program', run: () => navigation.open('knowledge.program', {}) },
  ]);
  const open = (row: Row): void => {
    const setting = settings.find((one) => one.id === row.id);
    if (setting) change(setting);
  };
  return <SectionList cursor={cursor} focused={focused} onOpen={open} />;
}
