// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a project beside the session map, with all its tabs, on the session or the file of a card.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FileView } from '@/components/files/FileView';
import { ProjectPage, useProjectRuns } from '@/components/project/ProjectPage';
import { TWO_PANE } from '@/components/project/tabs/FilesTab';
import { useHeldTab, type HeldStart } from '@/components/project/useHeldTab';
import { HeaderButton } from '@/components/HeaderButton';
import type { OpenTab } from '@/files/editors/model';
import { useFileAtStart } from '@/files/editors/useFileAtStart';
import { usePaneMode } from '@/layout/PaneLayout';
import type { Project } from '@/projects/model';

/** The file alone, where the tree has no room beside it, and the way to the tree. */
function FileAlone({ file, onBack }: { file: OpenTab; onBack: () => void }) {
  return (
    <View style={styles.fill}>
      <View style={styles.back}>
        <HeaderButton icon="arrow-back" accessibilityLabel="All the files" onPress={onBack} />
      </View>
      <FileView source={{ kind: 'project', root: file.root, path: file.path }} inline />
    </View>
  );
}

export function InProject({ project, start, file, onClose }: { project: Project; start: HeldStart; file?: OpenTab; onClose: () => void }) {
  const nav = useHeldTab(project.id, useProjectRuns(project), start);
  const isNarrow = usePaneMode(TWO_PANE) === 'single';
  const [isAlone, setAlone] = useState(!!file);
  useFileAtStart(project, file);
  return <ProjectPage id={project.id} nav={nav} onClose={onClose} file={file && isAlone && isNarrow ? <FileAlone file={file} onBack={() => setAlone(false)} /> : undefined} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  back: { flexDirection: 'row' },
});
