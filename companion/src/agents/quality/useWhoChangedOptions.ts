// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { openWhoChanged } from '@/agents/routes';
import type { SheetOption } from '@/components/Sheet';
import { useCapability } from '@/store/connection';
import { WHO_CHANGED } from '@axiboard/shared/agents-quality-checks';

/** The rows of a file's menu: who changed it. filePath is the file's whole path on the computer. */
export function useWhoChangedOptions(): (filePath: string) => SheetOption[] {
  const can = useCapability('get-file-sessions');
  return (filePath) => (can ? [{ label: WHO_CHANGED, onPress: () => openWhoChanged(filePath) }] : []);
}
