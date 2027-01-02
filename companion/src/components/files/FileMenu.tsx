// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "more" menu of an open file: the header's buttons that have no room, with the same labels.

import { Platform } from 'react-native';

import { ASK_SELECTION, useAskSelection } from '@/components/agents/ask/AskSelectionButton';
import { useWhoChanged } from '@/components/agents/quality/WhoChangedButton';
import { useFontSizeOptions } from '@/components/files/FontSizeButtons';
import type { FileButtonKey } from '@/components/files/header-fit';
import { useShareFile } from '@/components/files/ShareButton';
import { Sheet, type SheetOption } from '@/components/Sheet';
import type { KnownContent } from '@/files/download';
import { WHO_CHANGED } from '@axiboard/shared/agents-quality-checks';

/** What the file view does itself. */
export type MenuPick = 'find' | 'raw' | 'undo' | 'redo' | 'window' | 'tools';

type Props = {
  visible: boolean;
  /** The buttons that are not in the header. */
  keys: readonly FileButtonKey[];
  name: string;
  root: string;
  path: string;
  /** The file on the computer; empty for a file of this phone. */
  filePath: string;
  known: KnownContent | undefined;
  read: () => Promise<string> | undefined;
  findOpen: boolean;
  /** What the button of the preview does now. */
  previewLabel: string;
  canUndo: boolean;
  canRedo: boolean;
  onPick: (pick: MenuPick) => void;
  onClose: () => void;
};

const row = (label: string, onPress: (() => void) | null): SheetOption[] => (onPress ? [{ label, onPress }] : []);

// iOS shows no share sheet and no alert over a sheet still closing.
const AFTER_SHEET_MS = Platform.OS === 'ios' ? 450 : 0;
const later = (run: (() => void) | null): (() => void) | null => run && (() => void setTimeout(run, AFTER_SHEET_MS));

export function FileMenu({ visible, keys, name, root, path, filePath, known, read, findOpen, previewLabel, canUndo, canRedo, onPick, onClose }: Props) {
  const ask = useAskSelection(filePath, read);
  const who = useWhoChanged(filePath);
  const share = useShareFile(root, path, name, known);
  const sizes = useFontSizeOptions();
  const rows: Partial<Record<FileButtonKey, SheetOption[]>> = {
    find: row(findOpen ? 'Close find' : 'Find in file', () => onPick('find')),
    size: sizes,
    raw: row(previewLabel, () => onPick('raw')),
    // These stay: one step is seldom enough.
    undo: [{ label: 'Undo', onPress: () => onPick('undo'), disabled: !canUndo, stay: true }],
    redo: [{ label: 'Redo', onPress: () => onPick('redo'), disabled: !canRedo, stay: true }],
    ask: row(ASK_SELECTION, later(ask)),
    who: row(WHO_CHANGED, later(who)),
    share: row(`Share ${name}`, later(share)),
    tools: row(
      'Lines, folds and language…',
      later(() => onPick('tools')),
    ),
    window: row('Open in a window of its own', () => onPick('window')),
  };
  return <Sheet visible={visible} title={name} options={keys.flatMap((key) => rows[key] ?? [])} onClose={onClose} />;
}
