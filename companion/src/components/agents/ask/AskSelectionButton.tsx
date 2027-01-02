// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent about the text selected in a file of the computer (the desktop's editor menu): the session starts in the
// project that holds the file, else in the one the Ask screen picks.

import { Alert } from 'react-native';

import { askAbout } from '@/agents/ask/about';
import { useCanAsk } from '@/agents/ask/reads';
import { HeaderButton } from '@/components/HeaderButton';
import { useProjectTree } from '@/projects/queries';
import type { Project } from '@axiboard/shared/remote/dto';

/** The project that holds a file, in its own folder or an attached one: the one of the longest path. */
function projectHolding(projects: readonly Project[], file: string): string | undefined {
  const folders = projects.flatMap((project) => [project.root, ...(project.folders ?? []).map((folder) => folder.path)].map((path) => ({ id: project.id, path })));
  const holding = folders.filter(({ path }) => path && (file.startsWith(`${path}/`) || file.startsWith(`${path}\\`)));
  return holding.sort((a, b) => b.path.length - a.path.length)[0]?.id;
}

export const ASK_SELECTION = 'Ask an agent about the selection';

export function AskSelectionButton({ filePath, read }: { filePath: string; read: () => Promise<string> | undefined }) {
  const ask = useAskSelection(filePath, read);
  return ask ? <HeaderButton icon="chatbubble-ellipses-outline" accessibilityLabel={ASK_SELECTION} onPress={ask} /> : null;
}

/** What the button does, for a menu too; null with a computer that cannot be asked. */
export function useAskSelection(filePath: string, read: () => Promise<string> | undefined): (() => void) | null {
  const canAsk = useCanAsk();
  const tree = useProjectTree();
  if (!canAsk) return null;
  const ask = async () => {
    try {
      const selection = await read();
      if (!selection?.trim()) return Alert.alert('Select text in the file first.');
      askAbout({ projectId: projectHolding(tree.data?.projects ?? [], filePath), selection });
    } catch (err) {
      Alert.alert('Could not read the selection', err instanceof Error ? err.message : String(err));
    }
  };
  return () => void ask();
}
