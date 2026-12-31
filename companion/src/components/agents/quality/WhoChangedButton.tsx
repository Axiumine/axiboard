// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { openWhoChanged } from '@/agents/routes';
import { HeaderButton } from '@/components/HeaderButton';
import { useCapability } from '@/store/connection';
import { WHO_CHANGED } from '@axiboard/shared/agents-quality-checks';

export function WhoChangedButton({ filePath }: { filePath: string }) {
  const can = useCapability('get-file-sessions');
  return can ? <HeaderButton icon="time-outline" accessibilityLabel={WHO_CHANGED} onPress={() => openWhoChanged(filePath)} /> : null;
}
