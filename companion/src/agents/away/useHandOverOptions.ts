// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { openHandOver } from '@/agents/routes';
import type { SheetOption } from '@/components/Sheet';
import { useCapability } from '@/store/connection';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';

/** The rows of the menu of a plan item or a todo that hand it over for the night. */
export function useHandOverOptions(projectId: string): (itemText: string) => SheetOption[] {
  const supported = useCapability('hand-over-tonight');
  return (itemText) => (supported ? [{ label: `${AWAY_WORDS.handOver}…`, onPress: () => openHandOver({ projectId, itemText }) }] : []);
}
